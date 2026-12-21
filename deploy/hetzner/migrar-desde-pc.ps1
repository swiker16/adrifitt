# Sube al servidor de Hetzner los datos de la app que funcionaba en este PC (Windows): la base de datos PostgreSQL
# y la carpeta de archivos (fotos, vídeos, analíticas). En el servidor, importar-datos.sh SUSTITUYE la base de datos
# por la de este PC (antes guarda una copia de la que había) y sube los archivos al bucket.
#
# Uso, en PowerShell desde la carpeta del repositorio (p. ej. C:\adrifit\app):
#   powershell -ExecutionPolicy Bypass -File deploy\hetzner\migrar-desde-pc.ps1
# Opcional: -Servidor <IP o dominio> (por defecto adrifitt.es), -Usuario <usuario SSH> (por defecto adrifitt).
#
# Necesita: este PC con acceso SSH al servidor (su clave en ~/.ssh/authorized_keys del usuario adrifitt), PostgreSQL
# instalado (pg_dump) y la app de este PC parada, para que nadie cambie datos durante el traslado.
param(
    [string]$Servidor = 'adrifitt.es',
    [string]$Usuario = 'adrifitt'
)
$ErrorActionPreference = 'Stop'
$repo = Resolve-Path (Join-Path $PSScriptRoot '..\..')
$backend = Join-Path $repo 'adrifit-backend'
$destino = "$Usuario@$Servidor"

function Paso($texto) { Write-Host "`n== $texto" -ForegroundColor Cyan }
function Fallo($texto) { Write-Host "`n$texto" -ForegroundColor Red; exit 1 }

# ---- Configuración de la app de este PC (la misma que lee run.ps1) ----
Paso '1/6 Leyendo la configuración de la app de este PC'
$cfg = @{}
$envFile = Join-Path $backend '.env'
if (Test-Path $envFile) {
    Get-Content $envFile | Where-Object { $_ -match '^\s*[A-Za-z_][A-Za-z0-9_]*\s*=' } | ForEach-Object {
        $name, $value = $_ -split '=', 2
        $cfg[$name.Trim()] = $value.Trim().Trim('"')
    }
}
function Valor($name, $porDefecto) {
    $v = [Environment]::GetEnvironmentVariable($name)
    if (-not $v) { $v = $cfg[$name] }
    if (-not $v) { $v = $porDefecto }
    return $v
}
$dbUrl = Valor 'DB_URL' 'jdbc:postgresql://localhost:5432/adrifit'
if ($dbUrl -match '^jdbc:h2') {
    Fallo 'La app de este PC usa H2 (run.ps1 -Local), no PostgreSQL: este script no sirve para eso. Pregúntale a Claude.'
}
if ($dbUrl -notmatch '^jdbc:postgresql://([^:/]+)(?::(\d+))?/([^?]+)') { Fallo "No entiendo DB_URL: $dbUrl" }
$dbHost = $Matches[1]; $dbPort = if ($Matches[2]) { $Matches[2] } else { '5432' }; $dbName = $Matches[3]
$dbUser = Valor 'DB_USERNAME' 'adrifit'
$dbPassword = Valor 'DB_PASSWORD' ''
$uploadsDir = Valor 'STORAGE_BASE_DIR' 'uploads'
if (-not [System.IO.Path]::IsPathRooted($uploadsDir)) { $uploadsDir = Join-Path $backend $uploadsDir }
Write-Host "Base de datos: $dbName en ${dbHost}:$dbPort (usuario $dbUser)"
Write-Host "Archivos:      $uploadsDir"

# pg_dump: en el PATH o en la instalación normal de PostgreSQL (la versión más nueva).
$pgDump = (Get-Command pg_dump -ErrorAction SilentlyContinue).Source
if (-not $pgDump) {
    $pgDump = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\pg_dump.exe' -ErrorAction SilentlyContinue |
        Sort-Object { [int]$_.Directory.Parent.Name } -Descending | Select-Object -First 1 -ExpandProperty FullName
}
if (-not $pgDump) { Fallo 'No encuentro pg_dump. ¿Está PostgreSQL instalado en este PC?' }
$version = (& $pgDump --version) -replace '.*?(\d+)(\.\d+)?.*', '$1'
Write-Host "pg_dump:       $pgDump (PostgreSQL $version)"
if ([int]$version -gt 18) { Fallo "PostgreSQL $version es más nuevo de lo que sabe leer el servidor (hasta 18). Pregúntale a Claude." }

# ---- Acceso al servidor ----
Paso "2/6 Comprobando el acceso SSH a $destino"
& ssh -o BatchMode=yes -o ConnectTimeout=10 -o StrictHostKeyChecking=accept-new $destino 'test -x ~/adrifitt/deploy/hetzner/importar-datos.sh || (cd ~/adrifitt && git pull -q --ff-only)' 2>$null
if ($LASTEXITCODE -ne 0) {
    $pub = Get-ChildItem "$env:USERPROFILE\.ssh\id_*.pub" -ErrorAction SilentlyContinue | Select-Object -First 1
    Write-Host "`nEste PC no puede entrar al servidor por SSH." -ForegroundColor Red
    if (-not $pub) { Write-Host 'Primero crea una clave:  ssh-keygen -t ed25519   (pulsa Enter a todo)' }
    Write-Host 'Luego añade la clave PÚBLICA de este PC al servidor. La ves con:'
    Write-Host '  type $env:USERPROFILE\.ssh\id_ed25519.pub'
    Write-Host 'Y en el servidor (desde el otro PC o la consola web de Hetzner), como adrifitt:'
    Write-Host '  echo "PEGA-AQUI-LA-LINEA-ssh-ed25519..." >> ~/.ssh/authorized_keys'
    exit 1
}
Write-Host 'Acceso SSH correcto.'

$respuesta = Read-Host "`n¿Has parado la app de este PC (backend y web)? Si sigue abierta alguien podría cambiar datos. (s/n)"
if ($respuesta -notmatch '^[sS]') { Fallo 'Párala y vuelve a lanzar el script.' }
$respuesta = Read-Host "Esto SUSTITUYE los datos que haya ahora en $Servidor por los de este PC (se guarda una copia antes). ¿Seguimos? (s/n)"
if ($respuesta -notmatch '^[sS]') { Fallo 'Cancelado.' }

# ---- Exportar ----
$tmp = Join-Path $env:TEMP "adrifitt-migracion-$(Get-Date -Format yyyyMMdd-HHmmss)"
New-Item -ItemType Directory -Path $tmp | Out-Null
$dump = Join-Path $tmp 'adrifit.dump'
$tar = Join-Path $tmp 'uploads.tar'
try {
    Paso '3/6 Exportando la base de datos (pg_dump)'
    $env:PGPASSWORD = $dbPassword
    & $pgDump -h $dbHost -p $dbPort -U $dbUser -d $dbName -Fc -f $dump
    if ($LASTEXITCODE -ne 0) { Fallo 'pg_dump ha fallado (mira el mensaje de arriba: ¿está PostgreSQL arrancado? ¿la contraseña de .env?).' }
    Write-Host ("Copia: {0:N1} MB" -f ((Get-Item $dump).Length / 1MB))

    Paso '4/6 Empaquetando los archivos'
    $remotoTar = ''
    if ((Test-Path $uploadsDir) -and (Get-ChildItem $uploadsDir -Recurse -File | Select-Object -First 1)) {
        $files = Get-ChildItem $uploadsDir -Recurse -File
        Write-Host ("{0} archivo(s), {1:N1} MB" -f $files.Count, (($files | Measure-Object Length -Sum).Sum / 1MB))
        & tar.exe -cf $tar -C $uploadsDir .
        if ($LASTEXITCODE -ne 0) { Fallo 'No se ha podido empaquetar la carpeta de archivos.' }
        $remotoTar = '/tmp/uploads.tar'
    } else {
        Write-Host 'No hay archivos que subir.'
    }

    Paso '5/6 Subiendo al servidor (puede tardar si hay muchos vídeos)'
    $subir = @($dump)
    if ($remotoTar) { $subir += $tar }
    & scp @subir "${destino}:/tmp/"
    if ($LASTEXITCODE -ne 0) { Fallo 'La subida ha fallado.' }

    Paso '6/6 Importando en el servidor'
    & ssh -t $destino "cd ~/adrifitt && git pull -q --ff-only && deploy/hetzner/importar-datos.sh /tmp/adrifit.dump $remotoTar"
    if ($LASTEXITCODE -ne 0) { Fallo 'La importación en el servidor ha fallado: copia el mensaje de arriba y pásaselo a Claude.' }
} finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
    Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}

Write-Host "`nListo. Entra en https://$Servidor y comprueba que están los clientes con sus fotos y vídeos." -ForegroundColor Green
Write-Host 'Cuando lo hayas comprobado, borra los datos de este PC (base de datos y carpeta de archivos): ya no hacen falta aquí.'
