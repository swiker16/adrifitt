# Despliegue en Hetzner Cloud

Toda la app en **un servidor** de Hetzner Cloud con Docker Compose, y los archivos (fotos, vídeos, PDF) en
**Hetzner Object Storage**:

```
Internet ─▶ Caddy (web + HTTPS automático) ─┬─▶ app Angular (archivos estáticos)
                                            └─▶ /api ─▶ backend Spring Boot ─┬─▶ PostgreSQL 17 (mismo servidor)
                                                                             └─▶ Object Storage (bucket privado)
```

| Pieza | Qué es | Precio aprox. (sin IVA) |
|---|---|---|
| Servidor | CX33: 4 vCPU, 8 GB RAM, 80 GB disco, Ubuntu 24.04, Falkenstein (`fsn1`) | ~8,50 €/mes |
| IPv4 pública | Necesaria para los clientes sin IPv6 | ~0,60 €/mes |
| Backups de Hetzner | Imagen diaria del disco entero, guarda 7 (20 % del servidor) | ~1,70 €/mes |
| Object Storage | Incluye 1 TB de espacio y 1 TB de tráfico de salida | ~5–6 €/mes |
| Emails | SMTP externo (ver «Emails») | 0–1 €/mes |
| **Total** | | **~16–17 €/mes + IVA** |

Comprueba los precios exactos en la consola al crear cada cosa: Hetzner los cambió en 2026.

Por qué así:

- **Un solo backend**: la tarea diaria (renovaciones, cobros), los recordatorios de cada minuto y los límites de intentos de
  login viven en el proceso. Nunca arranques dos copias del contenedor `api`.
- **PostgreSQL en el mismo servidor**: Hetzner no tiene base de datos gestionada. Las copias las hacen `backup.sh` (cada
  noche, también a Object Storage) y los Backups de Hetzner (disco entero).
- **8 GB de RAM** (y no el CX23 de 4 GB): las imágenes se construyen en el propio servidor (Maven y Angular) mientras
  la app sigue en marcha, y Postgres y la JVM conviven. Con 100 clientes va holgado.
- **Object Storage** y no el disco: 1 TB por ~5 €, fuera del servidor (si el servidor se rompe, los vídeos siguen ahí) y
  sin tener que ampliar disco cuando crezcan los vídeos (~15 GB/mes con 100 clientes).

## 1. Crear el proyecto y el servidor

1. Cuenta en [console.hetzner.cloud](https://console.hetzner.cloud) y un proyecto nuevo «AdriFitt».
2. **Security › SSH keys › Add SSH key**: pega tu clave pública (`~/.ssh/id_ed25519.pub`; si no tienes,
   `ssh-keygen -t ed25519`).
3. **Firewalls › Create firewall** «adrifitt», reglas de entrada (todo lo demás queda cerrado):
   - TCP 22 (SSH). Mejor solo desde tu IP si es fija.
   - TCP 80 y TCP 443 (web; el 80 hace falta para el certificado y redirige a https).
   - UDP 443 (HTTP/3, opcional).

   Importante: usa este firewall de Hetzner y no `ufw` en el servidor. Docker abre sus puertos por delante de `ufw`.
4. **Servers › Add server**:
   - Location: **Falkenstein** (o Núremberg; mejor la misma ubicación que el Object Storage).
   - Image: **Ubuntu 24.04**.
   - Type: Shared vCPU › x86 › **CX33**.
   - Networking: IPv4 + IPv6.
   - SSH key: la tuya. Firewall: «adrifitt». **Backups: activado**.
   - Name: `adrifitt`.
5. Apunta la IPv4 (y la IPv6) que te da.

## 2. Object Storage (archivos y copias)

1. **Object Storage › Create bucket**, ubicación **Falkenstein (fsn1)**, visibilidad **Private**:
   - `adrifitt-archivos-XXXX` para los archivos de la app.
   - `adrifitt-copias-XXXX` para las copias de la base de datos.

   Los nombres son únicos en todo Hetzner: cambia `XXXX` por algo tuyo.
2. **Security › S3 credentials › Generate credentials**. Guarda el *Access key* y el *Secret key* (el secreto solo se
   ve una vez). Van en `.env` como `AWS_ACCESS_KEY_ID` y `AWS_SECRET_ACCESS_KEY`.
3. Opcional pero recomendable: que el bucket de copias borre solo las de más de 30 días. Desde tu ordenador, con la
   [AWS CLI](https://aws.amazon.com/cli/) y esas claves:

   ```bash
   aws s3api put-bucket-lifecycle-configuration --endpoint-url https://fsn1.your-objectstorage.com --region fsn1 \
     --bucket adrifitt-copias-XXXX --lifecycle-configuration \
     '{"Rules":[{"ID":"30-dias","Status":"Enabled","Filter":{"Prefix":"db/"},"Expiration":{"Days":30}}]}'
   ```

## 3. Dominio

En tu proveedor de DNS, registros `A` (IPv4) y `AAAA` (IPv6) del dominio (p. ej. `adrifitt.es`) a la IP del servidor.

Si el DNS está en **Cloudflare**, deja la nube **gris (solo DNS)**: con el proxy (nube naranja) el plan gratuito corta
las subidas de más de 100 MB y los vídeos de técnica llegan a 200 MB. Además, con el proxy Cloudflare pasaría a tratar
datos de los clientes (ver `docs/legal/encargados-del-tratamiento.md`).

Comprueba que ya resuelve antes de arrancar Caddy: `ping adrifitt.es` debe dar la IP del servidor.

## 4. Preparar el servidor (una vez)

Desde la carpeta del repositorio en tu ordenador:

```bash
ssh root@IP 'bash -s' < deploy/hetzner/setup-server.sh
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

En GitHub: repositorio › **Settings › Deploy keys › Add deploy key**, pega la clave, sin permiso de escritura. Después:

```bash
printf 'Host github.com\n  IdentityFile ~/.ssh/github\n' >> ~/.ssh/config
git clone git@github.com:swiker16/adrifitt.git ~/adrifitt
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
docker compose up -d --build
docker compose logs -f api
```

La primera vez tarda: la build de las dos imágenes (~5–10 min) y, en el primer arranque, el backend crea las tablas y
carga los ~183.000 alimentos de Open Food Facts (~1 min). Está listo cuando el log dice
`Started AdrifitBackendApplication`. Caddy pide el certificado HTTPS solo en cuanto el dominio resuelve.

Comprueba:

1. `https://tu-dominio` abre la web. Entra con el entrenador y cambia la contraseña.
2. Sube una foto a una receta y ábrela: el archivo aparece en el bucket (consola › Object Storage).
3. «Reportar un error» o un cuestionario de prueba: llega el email.
4. `./backup.sh` crea una copia en `/var/backups/adrifitt` y en el bucket de copias.

## Actualizar a una versión nueva

Cuando haya cambios en `main`:

```bash
cd ~/adrifitt/deploy/hetzner && ./deploy.sh
```

Baja el código, reconstruye las imágenes y reinicia lo que ha cambiado. Las migraciones de la base de datos se aplican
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
(`aws s3 cp --endpoint-url https://fsn1.your-objectstorage.com s3://adrifitt-copias-XXXX/db/FICHERO.dump .`).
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
que ya es el valor por defecto. Opciones:

- **Amazon SES** (región UE): ~0,10 $ por 1.000 emails. Es lo que ya dicen los documentos legales. Hay que verificar el
  dominio y pedir salir del *sandbox*. `MAIL_HOST=email-smtp.eu-west-1.amazonaws.com` y las credenciales SMTP de SES.
- **Brevo** (Francia, UE): plan gratuito de 300 emails al día, suficiente para 100 clientes. `MAIL_HOST=smtp-relay.brevo.com`.
  Si eliges este, cambia `LEGAL_EMAIL_PROVIDER` y `docs/legal/encargados-del-tratamiento.md`.

En los dos casos, añade al DNS los registros SPF y DKIM que te den, o los emails acabarán en spam.

## Crecer

Con ~200–300 clientes activos, o si `docker stats` muestra el backend cerca de su límite de 2 GB: consola › servidor ›
**Rescale** a CX43 (8 vCPU, 16 GB; el servidor se apaga un par de minutos) y sube `mem_limit` del `api` en
`docker-compose.yml`. Elige «solo CPU y RAM» si quieres poder volver a bajar: ampliar también el disco no tiene
vuelta atrás.

## Sin Object Storage

Quitando `SPRING_PROFILES_ACTIVE=s3` y las variables `STORAGE_S3_*` del `.env`, los archivos se guardan en el disco del
servidor (volumen Docker `uploads`). Funciona, pero entonces `backup.sh` no los copia: solo los Backups de Hetzner.
