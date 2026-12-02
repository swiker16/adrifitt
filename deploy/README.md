# Desplegar AdriFitt en Hetzner

Guía para pasar AdriFitt del PC con Windows a un servidor de Hetzner, paso a paso. Se hace una vez; después,
cada versión nueva se despliega con un solo comando ([día a día](#día-a-día)).

## Qué se monta

```
Internet ──443──▶ Caddy (HTTPS automático, la app Angular, /api ──▶ backend)
                           │
                           ├─▶ Backend (Spring Boot, Java 21) ──▶ PostgreSQL 18
                           │                                   └─▶ Object Storage (fotos, analíticas, vídeos)
                           └─  todo en Docker en un CPX12 (1 vCPU AMD, 2 GB, 40 GB)

Cada noche 03:30 ──▶ copia cifrada de la base de datos + archivos ──▶ bucket de copias (30 días)
```

| Pieza | Dónde | Coste aproximado |
|---|---|---|
| Servidor CPX12 (1 vCPU, 2 GB, 40 GB NVMe) | Hetzner Cloud, Núremberg (`nbg1`) o Helsinki (`hel1`) | ~14,51 € (Núremberg) / ~12,09 € (Helsinki) al mes |
| Object Storage (1 TB incluido) | Hetzner, la misma ubicación | ~7 €/mes |
| Backups del servidor (opcional, recomendado) | Hetzner, 7 copias diarias de todo el disco | +20 % del servidor (~4 €) |
| Emails | Brevo, plan gratuito (300/día) | 0 € |

Con 50 clientes la app usa unos 500 MB de RAM en reposo. En una prueba con los 50 a la vez (1 núcleo, 2 GB) cada
pantalla tardó de media 32 ms, enviar 50 seguimientos con 5 fotos a la vez unos 2 s cada uno, y nunca pasó de 650 MB.
Las imágenes las construye GitHub Actions: el servidor solo las descarga (compilar en 1 vCPU frenaría la app).

Ficheros de esta carpeta:

| Fichero | Para qué |
|---|---|
| `docker-compose.yml` | Los tres servicios (base de datos, backend, web) con límites de memoria y logs rotados |
| `Caddyfile` | Servidor web: HTTPS, cabeceras de seguridad, caché de la app y `/api` |
| `.env.example` | Plantilla de la configuración (contraseñas, dominio, S3, Brevo, datos legales, copias) |
| `scripts/setup-servidor.sh` | Prepara el servidor recién creado (seguridad, Docker, swap, copias nocturnas) |
| `scripts/desplegar.sh` | Despliega la última versión |
| `scripts/backup.sh` | Copia de seguridad (la lanza cron cada noche) |
| `scripts/restaurar.sh` | Recupera la base de datos de una copia |
| `scripts/importar-datos.sh` | Importa en el servidor los datos que vienen del PC |
| `windows/exportar-desde-windows.ps1` | Exporta del PC la base de datos y los archivos y los sube al servidor |

---

## 1. Clave SSH (en tu PC, una vez)

Para entrar al servidor sin contraseña. En PowerShell:

```powershell
ssh-keygen -t ed25519 -C "iker-adrifit"     # Enter a todo (o pon una frase de paso)
Get-Content $env:USERPROFILE\.ssh\id_ed25519.pub   # esto es lo que se pega en Hetzner
```

## 2. Crear el servidor en Hetzner Cloud

En [console.hetzner.cloud](https://console.hetzner.cloud): **New project** «AdriFitt» y, dentro, **Add Server**:

- **Location:** Nuremberg (`nbg1`), o Helsinki (`hel1`), que es algo más barato. Tiene que ser la misma que la del
  Object Storage. Con Helsinki: `STORAGE_S3_REGION=hel1`, `STORAGE_S3_ENDPOINT=https://hel1.your-objectstorage.com` y
  `LEGAL_HOSTING_PROVIDER=Hetzner Online GmbH (centros de datos en Finlandia, Unión Europea)` en el `.env`.
- **Image:** Ubuntu 24.04.
- **Type:** Shared vCPU → AMD → **CPX12** (1 vCPU, 2 GB, 40 GB). Si algún día se queda corto: *Rescale* a CPX22 en
  dos minutos (marca «solo CPU y RAM» para poder volver) y sube `BACKEND_MEMORY` / `DB_MEMORY` en el `.env`.
- **Networking:** IPv4 e IPv6.
- **SSH keys:** pega tu clave pública del paso 1.
- **Backups:** actívalo. Son copias de todo el disco, distintas de las nuestras, y sirven para volver atrás el servidor entero.
- **Firewalls** (opcional, además del cortafuegos que pone el script): permitir TCP 22, 80, 443 y UDP 443.
- **Name:** `adrifit`.

Apunta la **IPv4** y la **IPv6** que te da.

## 3. Object Storage: dos buckets privados

En el mismo proyecto, **Object Storage → Create Bucket**, dos veces, en **Nuremberg** y con visibilidad **privada**:

- `adrifit-archivos`: las fotos, analíticas y vídeos de la app.
- `adrifit-copias`: las copias de seguridad.

Los nombres son únicos en todo Hetzner: si alguno está cogido, usa otro (por ejemplo `adrifit-archivos-2026`) y ponlo en
el `.env`. Después, **Security → S3 credentials → Generate credentials** y apunta la *access key* y la *secret key*.
La secreta solo se ve en ese momento.

## 4. Dominio

En el DNS del dominio (Cloudflare):

| Tipo | Nombre | Valor | Proxy |
|---|---|---|---|
| A | `@` (o `adrifittpru.com`) | IPv4 del servidor | **DNS only (nube gris)** |
| AAAA | `@` | IPv6 del servidor | **DNS only** |

Nube **gris**: con el proxy de Cloudflare (nube naranja) se pierde la IP real de los clientes, que la app necesita para
los límites de intentos, y en España Cloudflare se bloquea durante los partidos de LaLiga.

**No cambies todavía el DNS si el dominio apunta ahora al PC**: se cambia al final de la migración ([paso 9](#9-pasar-los-datos-del-pc)).
Mientras tanto, el servidor no podrá sacar el certificado HTTPS. Es normal: Caddy lo vuelve a intentar solo.

## 5. Brevo (emails)

1. Crea la cuenta en [brevo.com](https://www.brevo.com) (plan gratuito).
2. **Senders, Domains & Dedicated IPs → Domains → Add a domain**: tu dominio. Brevo te da unos registros DNS (SPF,
   DKIM y DMARC); añádelos en Cloudflare tal cual y pulsa *Authenticate*. Sin esto, los emails acaban en spam.
3. **SMTP & API → SMTP → Generate a new SMTP key**. Apunta el *login* (algo como `xxxx@smtp-brevo.com`) y la clave.
   Es una clave SMTP, no una clave de API.

## 6. Preparar el servidor

Desde tu PC, en la carpeta del repo:

```powershell
scp deploy\scripts\setup-servidor.sh root@IPV4:/root/
ssh root@IPV4 "bash /root/setup-servidor.sh"
```

El script deja el servidor listo y seguro:
- crea el usuario `adrifit` con tu misma clave SSH;
- solo se entra por SSH con clave, y root ya no puede entrar;
- cortafuegos con solo SSH, 80 y 443, y fail2ban contra ataques a SSH;
- actualizaciones de seguridad automáticas (reinicia a las 04:30 si alguna lo necesita);
- 2 GB de swap, hora de Madrid, Docker y las copias de seguridad nocturnas.

Desde ahora se entra con `ssh adrifit@IPV4`.

## 7. Bajar el código al servidor

Con una **deploy key**: una clave de solo lectura que solo vale para este repo. En el servidor:

```bash
ssh adrifit@IPV4
ssh-keygen -t ed25519 -f ~/.ssh/github_adrifit -N "" -C "servidor-adrifit"
cat ~/.ssh/github_adrifit.pub
```

En GitHub: repo `swiker16/adrifitt` → **Settings → Deploy keys → Add deploy key**, pega la clave y **no** marques
*Allow write access*. Luego, en el servidor:

```bash
cat >> ~/.ssh/config <<'EOF'
Host github.com
  IdentityFile ~/.ssh/github_adrifit
  IdentitiesOnly yes
EOF
git clone git@github.com:swiker16/adrifitt.git /opt/adrifit/app
```

**Acceso a las imágenes.** GitHub Actions publica las imágenes de cada versión de `main` en ghcr.io (privadas). El
servidor necesita un token para descargarlas: GitHub → *Settings → Developer settings → Personal access tokens →
Tokens (classic) → Generate new token (classic)*, solo con el permiso **`read:packages`** (ghcr.io no admite los
tokens *fine-grained*). Luego, en el servidor:

```bash
docker login ghcr.io -u swiker16      # como contraseña, el token (queda guardado; no hay que repetirlo)
```

## 8. Configuración (`.env`) y primer despliegue

```bash
cd /opt/adrifit/app/deploy
cp .env.example .env && chmod 600 .env
openssl rand -base64 48          # una para DB_PASSWORD y otra para BACKUP_PASSPHRASE
openssl rand -base64 64 | tr -d '\n'; echo   # JWT_SECRET
nano .env
```

Rellena el dominio, las contraseñas, las claves S3 del paso 3, el login y la clave de Brevo del paso 5 y los datos
legales del responsable (`LEGAL_*`). Si vienes del PC, el script de exportación del paso 9 deja en
`config-del-pc.txt` los valores que usabas allí (entrenador, cuentas de prueba, datos legales…).

**Guarda una copia del `.env` en tu gestor de contraseñas.** Sin `BACKUP_PASSPHRASE` no se puede abrir ninguna copia de
seguridad.

Primer despliegue (descarga las imágenes de la última versión de `main`: un par de minutos). Si acabas de hacer
push, espera a que termine el CI en la pestaña *Actions* del repo:

```bash
/opt/adrifit/app/deploy/scripts/desplegar.sh
```

Termina con `OK Desplegado` cuando el backend ya responde.

## 9. Pasar los datos del PC

Así la app de verdad deja de estar en el PC y pasa al servidor. Hazlo en un rato tranquilo, porque la app estará
unos minutos sin servicio.

**En el PC** (PowerShell como administrador, en la carpeta del repo actualizada con `git pull`):

```powershell
powershell -ExecutionPolicy Bypass -File .\deploy\windows\exportar-desde-windows.ps1 -Servidor IPV4
```

El script:
1. Lee la configuración del servicio `AdriFit-Backend`.
2. **Para los servicios del PC.**
3. Exporta la base de datos y empaqueta los archivos.
4. Los sube al servidor.

Deja una copia en el escritorio (`adrifit-migracion`). `pg_dump.exe` no está firmado: si Windows lo bloquea, es Smart
App Control (mira la nota del final).

**En el servidor:**

```bash
/opt/adrifit/app/deploy/scripts/importar-datos.sh
```

Sustituye la base de datos del servidor por la del PC, sube los archivos al bucket (comprueba que llegan todos),
arranca la app y aplica las migraciones pendientes.

**Cambia el DNS** (paso 4) para que apunte al servidor. En unos minutos Caddy saca el certificado HTTPS. Si tarda,
lanza `cd /opt/adrifit/app/deploy && docker compose restart web`.

Cuando todo esté bien, borra la exportación del servidor (`rm -rf /opt/adrifit/migracion/*`) y `config-del-pc.txt`
del PC, porque tiene contraseñas.

Las sesiones abiertas se cierran con el cambio, porque el `JWT_SECRET` es nuevo: cada uno vuelve a entrar con su
usuario. Las notificaciones push y las passkeys siguen funcionando si el dominio es el mismo.

## 10. Comprobar

- [ ] `https://tu-dominio` abre con el candado y sin avisos.
- [ ] El entrenador entra y ve a sus clientes.
- [ ] Un cliente ve sus fotos antiguas (vienen del bucket) y puede enviar un seguimiento nuevo.
- [ ] En el login, «¿La has olvidado?» con tu email: llega el email de recuperación y no va a spam.
- [ ] Las páginas `/privacidad` y `/aviso-legal` muestran los datos del responsable, Hetzner y Brevo.
- [ ] A la mañana siguiente, `tail /opt/adrifit/backups/backup.log` termina con `OK Copia terminada`.

---

## Día a día

```bash
ssh adrifit@IPV4
/opt/adrifit/app/deploy/scripts/desplegar.sh                  # versión nueva (git pull + imágenes de GitHub + reiniciar)
/opt/adrifit/app/deploy/scripts/desplegar.sh --sin-construir  # solo aplicar cambios del .env

cd /opt/adrifit/app/deploy
docker compose ps                     # estado de los servicios
docker compose logs -f backend        # log del backend en directo (Ctrl+C para salir)
docker compose logs --since 1h web    # errores del servidor web de la última hora
df -h / && free -h                    # disco y memoria
```

Antes de reiniciar, `desplegar.sh` hace una copia de la base de datos (las migraciones la cambian) y espera a que el
backend responda. Si algo falla, los datos no se pierden: corrige y vuelve a lanzarlo.

## Copias de seguridad

- **Cada noche a las 03:30** (`scripts/backup.sh`):
  - la base de datos, cifrada con `BACKUP_PASSPHRASE` (AES-256), va a `adrifit-copias/db/`;
  - los archivos se copian en `adrifit-copias/archivos/`, y los que se borran en la app se guardan 30 días en
    `archivos-borrados/`;
  - lo que tiene más de 30 días se borra solo. Es lo que dice el registro de actividades: un cliente borrado
    desaparece de las copias en ese plazo.
  - El log queda en `/opt/adrifit/backups/backup.log`. Con `BACKUP_PING_URL` (por ejemplo, de
    [healthchecks.io](https://healthchecks.io), gratis) te llega un aviso el día que una copia falle.
- **Restaurar la base de datos:** `scripts/restaurar.sh` (la última) o `scripts/restaurar.sh adrifit-AAAAMMDD-HHMMSS.dump.enc`.
  Antes de sustituir nada hace una copia de lo que hay.
- **Recuperar archivos:** están en `adrifit-copias/archivos/`. Por ejemplo, todo de vuelta:
  `source /opt/adrifit/app/deploy/scripts/lib.sh && rclone_hz -- copy hz:adrifit-copias/archivos hz:adrifit-archivos`.
- **El servidor entero:** con los *Backups* de Hetzner (paso 2) se vuelve a cualquiera de los últimos 7 días desde la consola.

Una vez al mes conviene comprobar que una copia se puede restaurar de verdad (por ejemplo, en un servidor de prueba
de 1 hora, que cuesta céntimos).

## Si algo va mal

| Qué pasa | Qué mirar |
|---|---|
| No hay HTTPS o el navegador avisa del certificado | El DNS apunta a la IP del servidor y con **nube gris**; los puertos 80 y 443 están abiertos (firewall de Hetzner). `docker compose logs web` dice por qué falla Let's Encrypt |
| `desplegar.sh` dice que el backend se ha parado | Las últimas líneas del log que muestra. Lo típico es una variable mal en `.env` |
| «No puedo entrar en el bucket» | El nombre del bucket y la ubicación (`STORAGE_S3_ENDPOINT` y `STORAGE_S3_REGION` iguales que la del bucket), o las claves S3 |
| Los emails no llegan o van a spam | El dominio autenticado en Brevo (SPF, DKIM y DMARC en verde) y `MAIL_FROM` con ese mismo dominio |
| «No están las imágenes de …» | El CI de ese commit aún no ha terminado (pestaña *Actions*), o falta `docker login ghcr.io` (paso 7) |
| El disco se llena | `docker system df`. `docker builder prune` libera la caché de compilación |
| Smart App Control bloquea `pg_dump.exe` en el PC | Los programas de PostgreSQL para Windows no vienen firmados: hay que desactivar Smart App Control (Seguridad de Windows → Control de aplicaciones y navegador) |

## Seguridad en resumen

- Desde internet solo están abiertos Caddy (80/443) y SSH con clave. La base de datos y el backend solo se ven
  dentro de la red privada de Docker.
- El `.env` tiene permisos `600` y git no lo sube.
- Los buckets son privados: los archivos solo salen a través de la app, que comprueba quién puede verlos.
- Las copias de la base de datos van cifradas antes de salir del servidor.
- Los logs se rotan (5 × 10 MB por servicio) y Caddy no guarda registro de accesos: no se acumulan IPs ni datos.
