# Despliegue en Hetzner Cloud

Toda la app en **un servidor** de Hetzner Cloud con Docker Compose, y los archivos (fotos, vídeos, PDF) en
**Hetzner Object Storage**:

```
GitHub (push a main) ─▶ GitHub Actions construye las imágenes ─▶ GHCR ─▶ el servidor las descarga (deploy.sh)

Internet ─▶ Caddy (web + HTTPS automático) ─┬─▶ app Angular (archivos estáticos)
                                            └─▶ /api ─▶ backend Spring Boot ─┬─▶ PostgreSQL 17 (mismo servidor)
                                                                             └─▶ Object Storage (bucket privado)
```

| Pieza | Qué es | Precio aprox. (sin IVA) |
|---|---|---|
| Servidor | CPX12: 1 vCPU AMD, 2 GB RAM, 40 GB disco, Ubuntu 24.04, Falkenstein (`fsn1`) | 11,49 €/mes |
| IPv4 pública | Necesaria para los clientes sin IPv6 | 0,50 €/mes |
| Backups de Hetzner | Imagen diaria del disco entero, guarda 7 (20 % del servidor) | 2,30 €/mes |
| Object Storage | Precio fijo por todos los buckets; incluye 1 TB de espacio y 1 TB de tráfico | 6,49 €/mes |
| Emails | Brevo, plan gratuito (ver «Emails») | 0 €/mes |
| **Total** | | **~20,80 €/mes + IVA ≈ 25 €** (más el dominio) |

Precios de la consola de Hetzner en diciembre de 2026 (Falkenstein/Núremberg). Hetzner los cambió en 2026: la página
**Usage** de la consola muestra lo que se lleva gastado cada mes.

Por qué así:

- **Un solo backend**: la tarea diaria (renovaciones, cobros), los recordatorios de cada minuto y los límites de intentos de
  login viven en el proceso. Nunca arranques dos copias del contenedor `api`.
- **PostgreSQL en el mismo servidor**: Hetzner no tiene base de datos gestionada. Las copias las hacen `backup.sh` (cada
  noche, también a Object Storage) y los Backups de Hetzner (disco entero).
- **Imágenes construidas en GitHub**: compilar Java y Angular no cabe cómodo en 2 GB. GitHub Actions construye las
  imágenes en cada push a `main` y las publica en su registro privado (GHCR); el servidor solo las descarga.
- **2 GB de RAM** (CPX12): el backend usa ~450 MB, Postgres ~125 MB y Caddy ~20 MB, con 2 GB de swap de margen.
  Para empezar va bien; si se queda corto se amplía en un par de minutos (ver «Crecer»).
- **Object Storage** y no el disco: 1 TB por ~5 €, fuera del servidor (si el servidor se rompe, los vídeos siguen ahí) y
  sin tener que ampliar disco cuando crezcan los vídeos (~15 GB/mes con 100 clientes).

## 1. Crear el proyecto y el servidor

1. Cuenta en [console.hetzner.cloud](https://console.hetzner.cloud) y un proyecto nuevo «AdriFitt».
2. **Security › SSH keys › Add SSH key**: pega tu clave pública y márcala como *default*. Para crearla, en
   PowerShell o Terminal: `ssh-keygen -t ed25519`, y la pública se ve con
   `Get-Content $env:USERPROFILE\.ssh\id_ed25519.pub` (Windows) o `cat ~/.ssh/id_ed25519.pub` (Mac/Linux).
3. **Firewalls › Create firewall** «adrifitt», reglas de entrada (todo lo demás queda cerrado):
   - TCP 22 (SSH). Mejor solo desde tu IP si es fija.
   - TCP 80 y TCP 443 (web; el 80 hace falta para el certificado y redirige a https).
   - UDP 443 (HTTP/3, opcional).

   Importante: usa este firewall de Hetzner y no `ufw` en el servidor. Docker abre sus puertos por delante de `ufw`.
4. **Servers › Add server**:
   - Location: **Falkenstein** (o Núremberg; mejor la misma ubicación que el Object Storage).
   - Image: **Ubuntu 24.04**.
   - Type: Shared vCPU › x86 (AMD) › **CPX12**.
   - Networking: IPv4 + IPv6.
   - SSH key: la tuya. Firewall: «adrifitt». **Backups: activado**.
   - Name: `adrifitt`.
5. Apunta la IPv4 (y la IPv6) que te da.

## 2. Object Storage (archivos y copias)

1. **Object Storage › Create bucket**, ubicación **Falkenstein (fsn1)**, visibilidad **Private**:
   - `adrifitt-prod` para los archivos de la app.
   - `adrifitt-copias` para las copias de la base de datos.

   Los nombres son únicos en todo Hetzner: si uno está cogido, añade algo detrás.
2. **Security › S3 credentials › Generate credentials**. Guarda el *Access key* y el *Secret key* (el secreto solo se
   ve una vez). Van en `.env` como `AWS_ACCESS_KEY_ID` y `AWS_SECRET_ACCESS_KEY`.
3. **Necesario para el RGPD** (la política de privacidad dice que las copias se borran a los 30 días como máximo): que el
   bucket de copias borre solo las de más de 30 días. Ya en el servidor, con el `.env` rellenado (paso 5), desde
   `~/adrifitt/deploy/hetzner` (usa el bucket, la región y las claves del `.env`):

   ```bash
   set -a; . <(grep -E '^(AWS_|STORAGE_S3_|BACKUP_S3_BUCKET)' .env); set +a
   docker run --rm -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY amazon/aws-cli \
     --endpoint-url "$STORAGE_S3_ENDPOINT" --region "$STORAGE_S3_REGION" \
     s3api put-bucket-lifecycle-configuration --bucket "$BACKUP_S3_BUCKET" --lifecycle-configuration \
     '{"Rules":[{"ID":"30-dias","Status":"Enabled","Filter":{"Prefix":"db/"},"Expiration":{"Days":30}}]}'
   ```

   El bucket de copias tiene que estar en la misma ubicación que el de archivos (`backup.sh` usa el mismo endpoint).

## 3. Dominio

En tu proveedor de DNS, registros `A` (IPv4) y `AAAA` (IPv6) del dominio a la IP del servidor (la IPv6 que da Hetzner es
un bloque `2a01:…::/64`: usa `2a01:…::1`). Para `www`, un `CNAME` al dominio. Cloudflare no vende dominios `.es`.

Si el DNS está en **Cloudflare**, deja la nube **gris (solo DNS)**: con el proxy (nube naranja) el plan gratuito corta
las subidas de más de 100 MB y los vídeos de técnica llegan a 200 MB. Además, con el proxy Cloudflare pasaría a tratar
datos de los clientes (ver `docs/legal/encargados-del-tratamiento.md`).

Comprueba que ya resuelve antes de arrancar Caddy: `ping tudominio.com` debe dar la IP del servidor.

## 4. Preparar el servidor (una vez)

Desde la carpeta del repositorio en tu ordenador:

```bash
# Mac / Linux
ssh root@IP 'bash -s' < deploy/hetzner/setup-server.sh
# Windows (PowerShell): quita los \r que Git añade a los ficheros en Windows
Get-Content deploy\hetzner\setup-server.sh -Raw | ssh root@IP "tr -d '\r' | bash -s"
```

Instala Docker y las actualizaciones de seguridad automáticas, crea el usuario `adrifitt` con tu misma clave SSH, cierra
el SSH con contraseña y el acceso como root, añade 2 GB de swap y programa la copia de la base de datos a las 03:15.
Desde entonces se entra con `ssh adrifitt@IP`.

## 5. Bajar el código y configurar

El repositorio es privado: el servidor necesita una **deploy key** (clave de solo lectura para este repositorio).

```bash
ssh adrifitt@IP
ssh-keygen -t ed25519 -N '' -f ~/.ssh/github -C adrifitt-servidor
cat ~/.ssh/github.pub
```

En GitHub: repositorio › **Settings › Deploy keys › Add deploy key**, pega la clave, sin permiso de escritura.

Las imágenes están en el registro privado de GitHub (GHCR) y el servidor necesita además un **token de solo lectura**:
GitHub › tu foto › **Settings › Developer settings › Personal access tokens › Tokens (classic) › Generate new token
(classic)**, nombre `adrifitt-servidor`, sin caducidad (o un año y lo renuevas), y **solo** el permiso `read:packages`.
Los tokens *fine-grained* no sirven para GHCR. Después:

```bash
printf 'Host github.com\n  IdentityFile ~/.ssh/github\n' >> ~/.ssh/config
git clone git@github.com:swiker16/adrifitt.git ~/adrifitt
docker login ghcr.io -u swiker16        # pega el token como contraseña (se guarda en el servidor)
cd ~/adrifitt/deploy/hetzner
cp .env.example .env
nano .env
```

En `.env`, como mínimo:

- `DOMAIN`, `ACME_EMAIL`, y el dominio en `PUBLIC_URL`, `CORS_ALLOWED_ORIGINS`, `WEBAUTHN_RP_ID`, `WEBAUTHN_ORIGINS`.
- `DB_PASSWORD`: `openssl rand -base64 32 | tr -d '/+='`.
- `JWT_SECRET`: `openssl rand -base64 64 | tr -d '\n'`.
- `TRAINER_USERNAME`, `TRAINER_EMAIL` y `TRAINER_PASSWORD` (provisional: la app pide cambiarla al entrar).
- `STORAGE_S3_BUCKET` (el de archivos), `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`. `BACKUP_S3_BUCKET` (el de copias).
- El SMTP (`MAIL_*`, ver «Emails»), `LEADS_NOTIFY_EMAIL` y `BUG_REPORTS_EMAIL`.
- Los datos `LEGAL_*` del responsable (Adri). Mientras falten, las páginas legales muestran un aviso.

Evita el carácter `$` en los valores (Docker Compose lo interpreta). Las claves generadas con `openssl` no lo llevan.

## 6. Arrancar

```bash
./deploy.sh
docker compose logs -f api
```

Las imágenes tienen que existir: GitHub Actions las publica al hacer merge a `main` (job «Docker images» del CI). En
el primer arranque el backend crea las tablas y carga los ~183.000 alimentos de Open Food Facts (~1–2 min). Está listo cuando el log dice
`Started AdrifitBackendApplication`. Caddy pide el certificado HTTPS solo en cuanto el dominio resuelve.

Comprueba:

1. `https://tu-dominio` abre la web. Entra con el entrenador y cambia la contraseña.
2. Sube una foto a una receta y ábrela: el archivo aparece en el bucket (consola › Object Storage).
3. «Reportar un error» o un cuestionario de prueba: llega el email.
4. `./backup.sh` crea una copia en `/var/backups/adrifitt` y en el bucket de copias.

## Traer los datos de una instalación anterior (p. ej. un PC)

Base de datos y archivos se trasladan tal cual: los usuarios entran con sus mismas contraseñas (tendrán que volver a
iniciar sesión, e instalar la app otra vez si cambia el dominio). Antes, **para la app antigua** para que nadie cambie
datos durante el traslado.

1. **Exportar la base de datos** en el PC (PowerShell, PostgreSQL instalado):

   ```
   pg_dump -h localhost -U adrifit -d adrifit -Fc -f adrifit.dump
   ```

   El `pg_restore` del servidor es de PostgreSQL 17: lee copias de pg_dump 17 o anteriores. Si el PC tiene PostgreSQL 18,
   cambia `postgres:17-alpine` por `postgres:18-alpine` en `docker-compose.yml` **antes del primer arranque**.
2. **Copiar al servidor** la copia y la carpeta de archivos (`adrifit-backend\uploads`, o la de `STORAGE_BASE_DIR`):

   ```
   scp adrifit.dump adrifitt@IP:/tmp/
   scp -r adrifit-backend\uploads adrifitt@IP:/tmp/uploads
   ```
3. **En el servidor**, cargar la base de datos (sustituye lo que hubiera) y subir los archivos al bucket. La clave de
   cada archivo en el bucket es su ruta dentro de `uploads`, igual que en disco:

   ```bash
   cd ~/adrifitt/deploy/hetzner
   docker compose stop api
   docker compose exec -T db pg_restore -U adrifit -d adrifit --clean --if-exists --no-owner < /tmp/adrifit.dump
   set -a; . <(grep -E '^(AWS_|STORAGE_S3_)' .env); set +a
   docker run --rm -v /tmp/uploads:/uploads:ro -e AWS_ACCESS_KEY_ID -e AWS_SECRET_ACCESS_KEY \
     -e AWS_REQUEST_CHECKSUM_CALCULATION=when_required \
     amazon/aws-cli --endpoint-url "$STORAGE_S3_ENDPOINT" --region "$STORAGE_S3_REGION" \
     s3 sync /uploads "s3://$STORAGE_S3_BUCKET/"
   docker compose start api
   rm -rf /tmp/adrifit.dump /tmp/uploads
   ```

   Si la app antigua tenía una versión más vieja, el backend aplica las migraciones que falten al arrancar.
4. Comprueba que salen los clientes, sus fotos y sus vídeos.

## Actualizar a una versión nueva

Cuando haya cambios en `main`:

```bash
cd ~/adrifitt/deploy/hetzner && ./deploy.sh
```

Espera a que el CI de `main` termine (publica las imágenes), y el script baja los ficheros de despliegue, descarga las
imágenes nuevas y reinicia lo que ha cambiado. Para volver a una versión anterior: `IMAGE_TAG=<sha del commit> ./deploy.sh`. Las migraciones de la base de datos se aplican
solas al arrancar el backend. La app se corta unos 20–30 segundos mientras arranca el backend nuevo: mejor hacerlo
fuera de horas de uso.

## Copias de seguridad

- **Cada noche (03:15)**: `backup.sh` hace un `pg_dump` en `/var/backups/adrifitt` (guarda 7 días, `BACKUP_LOCAL_DAYS`)
  y lo sube a `s3://BACKUP_S3_BUCKET/db/`. Log en `/var/backups/adrifitt/backup.log`.
- **Backups de Hetzner**: imagen diaria del servidor entero (7 días). Sirven para recuperar el servidor completo
  (consola › servidor › Backups › Rebuild).
- **Archivos**: están en Object Storage, fuera del servidor. Si quieres poder recuperar archivos borrados, activa el
  *versioning* del bucket de archivos (consola › bucket › Settings).

### Restaurar una copia

```bash
cd ~/adrifitt/deploy/hetzner
docker compose stop api
docker compose exec -T db pg_restore -U adrifit -d adrifit --clean --if-exists < /var/backups/adrifitt/adrifit-AAAA-MM-DD-HHMM.dump
docker compose start api
```

Una copia del bucket se baja antes con la AWS CLI
(`aws s3 cp --endpoint-url https://fsn1.your-objectstorage.com s3://adrifitt-copias/db/FICHERO.dump .`).
Prueba a restaurar una copia de vez en cuando (p. ej. en un servidor temporal): una copia sin probar no es una copia.

## Logs y estado

```bash
docker compose ps                      # estado de los contenedores
docker compose logs -f api             # backend (también web y db)
docker compose logs --since 24h api | grep ERROR
docker stats                           # memoria y CPU de cada contenedor
```

Docker guarda hasta 200 MB de log por contenedor (10 ficheros de 20 MB) y borra lo más antiguo: menos de los 3 meses
que dice la política de privacidad. Con `LOG_FORMAT=ecs` cada línea es un JSON (para llevarlos a otra herramienta).

Gráficas de CPU, disco y red: consola de Hetzner › servidor › Graphs. Para enterarte si la web cae, un monitor externo
gratuito (UptimeRobot, Better Stack…) que abra `https://tu-dominio` cada 5 minutos.

## Emails

Hetzner bloquea los puertos 25 y 465 de salida en las cuentas nuevas: el SMTP tiene que ir por el **587** (STARTTLS),
que ya es el valor por defecto.

**Brevo** (Francia, UE; plan gratuito de 300 emails al día, suficiente para 100 clientes):

1. Cuenta en [brevo.com](https://www.brevo.com). **Senders, Domains & Dedicated IPs › Domains › Add a domain**: tu
   dominio. Te da unos registros (DKIM, DMARC y un código de verificación) que se añaden en el DNS (Cloudflare:
   nube gris). Sin ellos los emails acaban en spam.
2. **SMTP & API › SMTP › Generate a new SMTP key**. En `.env`: `MAIL_HOST=smtp-relay.brevo.com`, `MAIL_PORT=587`,
   `MAIL_USERNAME` = el *login* que muestra esa página y `MAIL_PASSWORD` = la clave SMTP.
3. `MAIL_FROM=AdriFitt <no-reply@tudominio.com>` con el dominio verificado.
4. Aceptar su contrato de encargo (DPA) en la cuenta de Brevo.

Otro proveedor SMTP de la UE vale igual: cambia `LEGAL_EMAIL_PROVIDER` y `docs/legal/encargados-del-tratamiento.md`.

## Crecer

Si la app va lenta o `docker stats` muestra el backend cerca de su límite (1200 MB): consola › servidor › **Rescale** a
CPX22 (2 vCPU, 4 GB; el servidor se apaga un par de minutos) y sube `mem_limit` del `api` en `docker-compose.yml`
(p. ej. a `2500m`). Elige «solo CPU y RAM» si quieres poder volver a bajar: ampliar también el disco no tiene
vuelta atrás.

## Sin Object Storage

Quitando `SPRING_PROFILES_ACTIVE=s3` y las variables `STORAGE_S3_*` del `.env`, los archivos se guardan en el disco del
servidor (volumen Docker `uploads`). Funciona, pero entonces `backup.sh` no los copia: solo los Backups de Hetzner.
