<#
.SYNOPSIS
  Pasa los datos de AdriFitt del PC con Windows al servidor de Hetzner.

.DESCRIPTION
  1. Lee la configuración del servicio AdriFit-Backend (NSSM): base de datos y carpeta de archivos.
  2. Para el backend (y la web) para que nadie cambie datos mientras se copian.
  3. Exporta la base de datos (pg_dump) y empaqueta los archivos (fotos, analíticas, vídeos).
  4. Los sube al servidor (scp) en /opt/adrifit/migracion.
  Después, en el servidor:  /opt/adrifit/app/deploy/scripts/importar-datos.sh

  Los servicios del PC se quedan PARADOS: desde ese momento la app de verdad es la del servidor.
  Para volver atrás: Start-Service AdriFit-Backend, AdriFit-Web

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\exportar-desde-windows.ps1 -Servidor 203.0.113.10
#>
param(
  [Parameter(Mandatory = $true)][string]$Servidor,
  [string]$Usuario = "adrifit",
  [string]$PgBin = "C:\Program Files\PostgreSQL\18\bin",
  [string]$Servicio = "AdriFit-Backend",
  [string]$Nssm = "C:\adrifit\bin\nssm.exe",
  [string]$Uploads = "",
  [string]$Salida = "$env:USERPROFILE\Desktop\adrifit-migracion",
  [switch]$NoParar,
  [switch]$NoSubir
)
$ErrorActionPreference = "Stop"
function Paso($t) { Write-Host "==> $t" -ForegroundColor Cyan }
function Bien($t) { Write-Host " OK $t" -ForegroundColor Green }

# ── 1. Configuración del servicio ─────────────────────────────────────────────────────────────
Paso "Leyendo la configuración de $Servicio"
$envVars = @{}
if (Test-Path $Nssm) {
  $raw = (& $Nssm get $Servicio AppEnvironmentExtra 2>$null) -join "`n"
  foreach ($line in ($raw -replace "`0", "") -split "`r?`n") {
    if ($line -match '^\s*([A-Za-z_][A-Za-z0-9_]*)=(.*)$') { $envVars[$Matches[1]] = $Matches[2] }
  }
  $appDir = ((& $Nssm get $Servicio AppDirectory 2>$null) -join "") -replace "`0", ""
} else { $appDir = "C:\adrifit" }

$dbUrl  = if ($envVars.DB_URL) { $envVars.DB_URL } else { "jdbc:postgresql://localhost:5432/adrifit" }
$dbUser = if ($envVars.DB_USERNAME) { $envVars.DB_USERNAME } else { "adrifit" }
$dbPass = $envVars.DB_PASSWORD
if ($dbUrl -notmatch '//([^:/]+):?(\d+)?/([^?]+)') { throw "No entiendo DB_URL: $dbUrl" }
$dbHost = $Matches[1]; $dbPort = if ($Matches[2]) { $Matches[2] } else { "5432" }; $dbName = $Matches[3]
if (-not $dbPass) { $dbPass = Read-Host "Contraseña de PostgreSQL del usuario $dbUser" }

if (-not $Uploads) {
  $base = if ($envVars.STORAGE_BASE_DIR) { $envVars.STORAGE_BASE_DIR } else { "uploads" }
  $Uploads = if ([System.IO.Path]::IsPathRooted($base)) { $base } else { Join-Path $appDir $base }
}
if (-not (Test-Path $Uploads)) { throw "No encuentro la carpeta de archivos $Uploads (indícala con -Uploads)." }
$nArchivos = (Get-ChildItem $Uploads -Recurse -File | Measure-Object).Count
Bien "Base de datos $dbName en ${dbHost}:$dbPort (usuario $dbUser); archivos en $Uploads ($nArchivos)"

New-Item -ItemType Directory -Force -Path $Salida | Out-Null
# Configuración del PC para rellenar deploy/.env en el servidor (tiene contraseñas: bórrala después).
$envVars.GetEnumerator() | Sort-Object Name | ForEach-Object { "$($_.Name)=$($_.Value)" } |
  Set-Content -Encoding UTF8 (Join-Path $Salida "config-del-pc.txt")

# ── 2. Parar la app ───────────────────────────────────────────────────────────────────────────
if (-not $NoParar) {
  Paso "Parando AdriFit-Backend y AdriFit-Web"
  Stop-Service $Servicio -Force -ErrorAction SilentlyContinue
  Stop-Service AdriFit-Web -Force -ErrorAction SilentlyContinue
  Bien "Parados"
}

# ── 3. Exportar ───────────────────────────────────────────────────────────────────────────────
$dump = Join-Path $Salida "adrifit.dump"
$tgz  = Join-Path $Salida "uploads.tar.gz"
Paso "Exportando la base de datos"
$env:PGPASSWORD = $dbPass
try {
  & "$PgBin\pg_dump.exe" -h $dbHost -p $dbPort -U $dbUser -d $dbName -Fc -Z 6 --no-owner --no-acl -f $dump
  if ($LASTEXITCODE -ne 0) { throw "pg_dump ha fallado (código $LASTEXITCODE)" }
} finally { Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue }
Bien ("Base de datos: {0:N1} MB" -f ((Get-Item $dump).Length / 1MB))

Paso "Empaquetando $nArchivos archivos"
& tar.exe -czf $tgz -C $Uploads .
if ($LASTEXITCODE -ne 0) { throw "tar ha fallado (código $LASTEXITCODE)" }
Bien ("Archivos: {0:N1} MB" -f ((Get-Item $tgz).Length / 1MB))
"$nArchivos" | Set-Content -Encoding ASCII (Join-Path $Salida "num-archivos.txt")

# ── 4. Subir al servidor ──────────────────────────────────────────────────────────────────────
if (-not $NoSubir) {
  Paso "Subiendo a ${Usuario}@${Servidor}:/opt/adrifit/migracion"
  & scp.exe $dump $tgz (Join-Path $Salida "num-archivos.txt") "${Usuario}@${Servidor}:/opt/adrifit/migracion/"
  if ($LASTEXITCODE -ne 0) { throw "scp ha fallado (código $LASTEXITCODE)" }
  Bien "Subido"
  Write-Host ""
  Write-Host "Siguiente paso, en el servidor:" -ForegroundColor Yellow
  Write-Host "  ssh ${Usuario}@${Servidor} /opt/adrifit/app/deploy/scripts/importar-datos.sh"
}
Write-Host ""
Write-Host "En $Salida tienes la copia y config-del-pc.txt (con contraseñas: bórralo cuando hayas rellenado el .env)."
