# AdriFitt Backend

API REST de la plataforma de entrenamiento personal: clientes, planes y suscripciones, rutinas,
dietas, seguimientos, fotos de progreso, registro de entrenos, analíticas, mensajería, cobros,
emails, revisiones y tareas, reseñas e información de negocio.

## Stack

- Java 21 · Spring Boot 3.5 · Spring Security + JWT · Spring Data JPA
- PostgreSQL (producción) · H2 (tests y perfil `local`; solo entra en el jar con el perfil Maven `h2`)
- Flyway (migraciones versionadas) · OpenPDF · Spring Mail
- Maven (wrapper incluido)

## Arquitectura

Monolito modular organizado por *features*. Cada módulo tiene `controller → service → repository → domain`,
con `dto`/`mapper` para no exponer entidades. Los módulos se comunican con eventos de Spring cuando
no deben conocerse entre sí (p. ej. una suscripción publica `SubscriptionChargeEvent` y el módulo de
pagos crea el cobro; borrar un cliente publica `ClientDeletedEvent` y cada módulo borra sus datos).

```
com.adrifit.backend
├── auth           login, /me, cambio de contraseña
├── user           usuarios y roles (TRAINER / CLIENT)
├── client         clientes, alta con contraseña temporal + email de bienvenida
├── plan           planes (precio mensual, frecuencia de revisión, funcionalidades)
├── subscription   suscripciones mensuales, cambio/cancelación por el cliente, renovaciones
├── payment        cobros: tarjeta y Bizum (pasarela en modo test) y efectivo (solo entrenador)
├── email          bandeja de salida + envío (modo test o SMTP) y plantillas
├── message        chat cliente ⇄ entrenador (según plan)
├── workout        rutinas y asignación; tipos de serie (Aproximaciones, Serie lineal, Top Set, Back Off, rest-pause…)
├── workoutlog     registro de entrenos: carga y RIR por serie, progreso por ejercicio
├── diet           dietas y asignación
├── report         seguimientos (peso, medidas, sensaciones) y feedback del entrenador
├── photo          fotos de progreso
├── analysis       analíticas médicas (PDF)
├── task           tareas del entrenador y calendario de revisiones
├── testimonial    reseñas de clientes (una por cliente) para la landing
├── dashboard      paneles de entrenador y cliente, información de negocio
├── jobs           tareas diarias (renovaciones, recordatorios de revisión, plazos de conservación)
├── privacy        RGPD: datos del responsable, aceptación de la política, exportar datos, pedir la supresión, retención
└── common         seguridad, configuración, excepciones, almacenamiento, eventos
```

## Base de datos y migraciones

El esquema lo gestiona **Flyway** (`src/main/resources/db/migration`) y Hibernate solo lo **valida**
(`ddl-auto: validate`): si una entidad no coincide con la base de datos la aplicación no arranca.

| Migración | Contenido |
|---|---|
| `V1__initial_schema.sql` | Esquema original. En bases de datos creadas antes de Flyway se marca como *baseline*. |
| `V2__schema_review_and_new_modules.sql` | Corrige la deriva del antiguo `ddl-auto=update` (UNIQUE obsoleto en `subscriptions.client_id`, columna huérfana `clients.status`), añade FKs e índices que faltaban y crea las tablas nuevas. |
| `V3__one_current_subscription_per_client` (Java) | Índice único parcial en PostgreSQL: solo una suscripción *actual* por cliente. |
| `V4` – `V16` | Catálogo de planes y periodos de cobro, push y passkeys, vídeos de técnica, solicitudes y cuestionarios, plantillas de Adri (Java), transferencias, medidas, espacio de pruebas y recuperación de contraseña. `V9`/`V10` quedaron vacías / borran la antigua tabla `foods`. |
| `V17__food_products` (Java) | Base de alimentos local (`food_products`) con los productos de Open Food Facts vendidos en España (ODbL): crea la tabla, en PostgreSQL intenta el índice de trigramas (`pg_trgm`) y carga el fichero de `FOODS_CSV` (por defecto el incluido en el jar, ~183.000 productos, unos segundos; solo la primera vez). Detalles y cómo regenerar el fichero: [`tools/foods/README.md`](tools/foods/README.md). |
| `V18__diet_food_details.sql` | Marca y supermercado en los alimentos y alternativas de las dietas; kcal y macros propios en las alternativas. |
| `V19` – `V23` | Bloques de ejercicios de las rutinas, emails guardados sin enlaces con token (Java), un cobro por periodo de cada suscripción (Java) y fecha de referencia de los cobros (Java). `V21` no existe. |
| `V24__user_token_version.sql` | Versión de las sesiones de cada usuario (`users.token_version`, 0 para todos): una contraseña nueva cierra las sesiones abiertas. |
| `V70__exercise_videos.sql` | Vídeos demostrativos de los ejercicios: uno por ejercicio y espacio, asociado por el nombre normalizado (sin mayúsculas, tildes ni espacios de más), así que ninguna fila de rutina cambia. |
| `V69__privacy_consents.sql` | RGPD: versión y fecha de la política aceptada y del consentimiento de salud de cada usuario, solicitud de supresión, versión de la política en las solicitudes e índices para la retención. |

Una base de datos existente se actualiza sola al arrancar (`baseline-on-migrate`).

Los números solo crecen: una migración nueva lleva siempre la versión más alta + 1. Si aparece una
versión menor que la última ya aplicada, Flyway no deja arrancar esa base de datos (los tests no lo
ven, porque H2 empieza vacía). `V21` se saltó y no se usa nunca (`MigrationVersionsTest` lo comprueba).

> **Nota:** en la base de datos local las tablas `diets`, `diet_days`, `diet_meals`, `diet_foods`,
> `diet_alternatives` y `client_diets` pertenecen al usuario `postgres` (se crearon a mano). La app
> puede leer y escribir en ellas, pero no alterarlas en futuras migraciones (`V18` añade columnas a
> `diet_foods` y `diet_alternatives` y fallaría). Para corregirlo, ejecuta como `postgres` antes de
> arrancar:
>
> ```sql
> ALTER TABLE diets OWNER TO adrifit;       ALTER TABLE diet_days OWNER TO adrifit;
> ALTER TABLE diet_meals OWNER TO adrifit;  ALTER TABLE diet_foods OWNER TO adrifit;
> ALTER TABLE diet_alternatives OWNER TO adrifit; ALTER TABLE client_diets OWNER TO adrifit;
> ```

## Ejecutar

Requiere JDK 21. No hace falta instalar Maven. La forma más sencilla (localiza el JDK aunque no
tengas `JAVA_HOME`):

```powershell
.\run.ps1          # con PostgreSQL
.\run.ps1 -Local   # sin PostgreSQL: H2 + datos de demo
```

O con el wrapper directamente (necesita `JAVA_HOME`):

```powershell
$env:JAVA_HOME="C:\Program Files\Java\jdk-21.0.11"

# Con PostgreSQL (base de datos `adrifit`, usuario/contraseña `adrifit`)
.\mvnw.cmd spring-boot:run

# Sin PostgreSQL: H2 en fichero (./data) + datos de demo
.\mvnw.cmd -Ph2 spring-boot:run "-Dspring-boot.run.profiles=local"
```

H2 es una dependencia solo de los tests: el jar normal (`.\mvnw.cmd -DskipTests package`, el de producción) no
la lleva. El perfil Maven `h2` la añade para el modo local (`run.ps1 -Local` ya lo usa). Jar ejecutable con H2
para una demo sin PostgreSQL:

```powershell
.\mvnw.cmd -Ph2 -DskipTests package
java -jar target\adrifit-backend-0.0.1-SNAPSHOT-h2.jar --spring.profiles.active=local
```

Configuración privada: copia `.env.example` a `.env` (git lo ignora) y rellena `DB_PASSWORD` y `JWT_SECRET`;
`run.ps1` lo lee al arrancar. **En el repositorio no hay ninguna contraseña ni clave.**

Usuarios:

| Usuario | Notas |
|---|---|
| `trainer` (o `TRAINER_USERNAME`) | Entrenador. Se crea en el primer arranque con `TRAINER_PASSWORD`; si no está definida, con una contraseña aleatoria que se muestra **una sola vez** en el log |
| `cliente` | Solo perfil `local`: plan Premium con rutina, dieta, seguimientos, entrenos y chat |
| `carlos` | Solo perfil `local`: plan Básica, pago vencido, sin rutina |

Los clientes de demo usan `DEMO_PASSWORD` (o una aleatoria que aparece en el log).

### Producción: variables obligatorias

Guía completa para desplegar en un servidor de Hetzner con Docker Compose (PostgreSQL, backend y Caddy):
[`deploy/hetzner/README.md`](../deploy/hetzner/README.md).


- `JWT_SECRET`: clave propia (`openssl rand -base64 64`). Sin ella las sesiones se invalidan en cada reinicio.
- `DB_PASSWORD` y el resto de datos de la base de datos.
- `TRAINER_PASSWORD` antes del **primer** arranque (o usa la del log y cámbiala en *Ajustes*).
- `LEGAL_OWNER_NAME`, `LEGAL_TAX_ID`, `LEGAL_ADDRESS`, `LEGAL_EMAIL`: responsable del tratamiento que muestran
  `/privacidad` y `/aviso-legal` (RGPD y LSSI). Sin ellas las páginas avisan de que faltan y el log lo recuerda al
  arrancar. Checklist completa en [`docs/legal`](../docs/legal/README.md).
- `PAYMENTS_MODE`: déjala sin definir (o `transfer`). Con `PAYMENTS_MODE=test` la app **no arranca** fuera de los
  perfiles `local` y `test`, porque la pasarela simulada da por cobrados pagos que no existen.
- **Proxy inverso** (nginx, Caddy…): la app debe ir detrás de uno que ponga `X-Forwarded-For` y `X-Forwarded-Proto`
  (nginx: `proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;` y `proxy_set_header X-Forwarded-Proto $scheme;`).
  La IP de cada petición (límites de intentos) solo se toma de esas cabeceras si la conexión viene de un proxy de
  confianza: direcciones privadas o locales (`127.0.0.1`, `10.x`, `192.168.x`, `172.16-31.x`…) y las de `TRUSTED_PROXIES`.
  Si el proxy o la CDN tiene IP pública, añádela en `TRUSTED_PROXIES` (expresión regular, p. ej. `203\.0\.113\.10`);
  si no, todas las peticiones parecerán venir del proxy y los límites por IP serían comunes para todos.

## Tests

```powershell
.\mvnw.cmd test
```

GitHub Actions (`.github/workflows/ci.yml`) ejecuta `./mvnw verify` (Java 21) y la build de producción del
front (`npm ci` + `ng build`) en cada push y pull request.

Tests de integración (`*IT`) con Spring Boot + H2 en modo PostgreSQL, aplicando las mismas migraciones
Flyway que producción: auth, clientes, suscripciones, cobros, mensajería, workout log, fotos,
reseñas, tareas/revisiones, dashboards y seguridad (IDOR en PDFs, acceso entre clientes).

## Pagos y emails

- **Pagos sin pasarela** (`PAYMENTS_MODE=transfer`, el valor por defecto): los clientes pagan por **transferencia**
  a la cuenta del entrenador y él la confirma; el efectivo lo registra el entrenador. Tarjeta y Bizum se rechazan
  (409) y `GET /api/payments/methods` devuelve solo `TRANSFER`, así que la app no los ofrece. Las devoluciones de
  pagos con tarjeta o Bizum antiguos se anotan sin pasar por ninguna pasarela (el dinero se devuelve aparte).
- **Pagos simulados** (`PAYMENTS_MODE=test`, solo perfiles `local` y `test`; en cualquier otro la app no arranca):
  `TestPaymentGateway` valida los datos como una pasarela real pero no mueve dinero.
  Nunca se guarda el número de tarjeta ni el CVC (solo marca y últimos 4 dígitos).
  - Tarjeta `4242 4242 4242 4242` → aprobada (y cualquier otra tarjeta válida)
  - Tarjeta `4000 0000 0000 0002` → rechazada · `4000 0000 0000 9995` → fondos insuficientes
  - Bizum: cualquier móvil español → aprobado, salvo `600 000 000` → rechazado
  - Efectivo: solo lo registra el entrenador.
  Para usar una pasarela real basta con implementar `PaymentGateway` (Stripe, Redsys…) y elegirla en `PaymentGatewayConfig`.
- **Emails** (`MAIL_MODE=test`): se generan y guardan en la bandeja de salida (sección *Emails* del entrenador),
  no se envían. Con `MAIL_MODE=smtp` y `MAIL_HOST/MAIL_PORT/MAIL_USERNAME/MAIL_PASSWORD` se envían por SMTP.

Emails automáticos: bienvenida con contraseña temporal, restablecimiento de contraseña, cobro pendiente,
recibo de pago, cambios de suscripción, feedback del seguimiento y recordatorio de revisión.

## Captación de clientes nuevos (solicitudes)

Flujo: **solicitud → cuestionario → alta → activación**.

1. Formulario público `POST /api/public/leads` (nombre, email, teléfono, objetivo, plan de interés,
   consentimiento). Protección anti-spam: campo trampa (*honeypot*), máx. 10 envíos/hora por IP y sin
   duplicados para un email con una solicitud abierta. Respuesta siempre igual (no revela si el email existe).
   Emails: acuse al interesado y aviso al entrenador (`LEADS_NOTIFY_EMAIL` o el email de los entrenadores) + push.
2. El entrenador envía el **cuestionario** (enlace personal, caduca en 14 días; solo se guarda el SHA-256 del
   token) o **rechaza** con un email de «lo sentimos» y mensaje personal opcional.
3. El interesado responde (salud, lesiones, entrenamiento, alimentación, hábitos, plan y periodo) con
   **consentimiento explícito para datos de salud**. Aviso al entrenador (resalta lesiones/condiciones).
4. El entrenador **acepta** (plan, periodo y precio especial) → se crean cuenta, suscripción y primer cobro, y se
   envía un email de **activación** (enlace de 7 días) donde el cliente elige su contraseña y entra directamente;
   o **rechaza**. El cuestionario queda en la ficha del cliente y las notas clave (lesiones, alergias) en sus notas.
5. Las solicitudes se pueden borrar (RGPD) con sus respuestas de salud.

Estados: `NEW`, `QUESTIONNAIRE_SENT`, `QUESTIONNAIRE_COMPLETED`, `ACCEPTED`, `REJECTED` (tabla `leads`, Flyway V7).

## Vídeos demostrativos de los ejercicios

El entrenador graba (o sube) cómo se hace un ejercicio desde el editor de rutinas (*Vídeo demostrativo* en cada
ejercicio). Hay **un vídeo por ejercicio**, asociado por su nombre normalizado (`ExerciseKeys`: sin mayúsculas, tildes,
signos ni espacios de más), así que vale para todas las rutinas con ese ejercicio y subir otro lo sustituye en todas.

- Las rutinas solo llevan `demoVideo: {id, durationSeconds}` por ejercicio (una consulta por rutina); el vídeo no se
  descarga hasta que se pulsa **Ver vídeo**, que lo abre en un reproductor dentro de la app (rutina del cliente,
  registro de entreno y detalle de la rutina del entrenador). Sin vídeo no se muestra ningún botón.
- Mismo almacenamiento privado y enlaces firmados que los vídeos de técnica, con otra firma (`exercise:`): un enlace de
  un vídeo de técnica nunca abre un vídeo demostrativo con el mismo id ni al revés.
- El cliente solo puede abrir los vídeos de los ejercicios de su rutina activa y de su espacio (real o pruebas).

## Vídeos de técnica

El cliente graba un ejercicio con el móvil (o lo sube de la galería) para que el entrenador le corrija la
técnica; el entrenador responde con una corrección escrita y también puede enviar vídeos de ejemplo a
cada cliente. Ambos reciben notificación push.

- Formatos: MP4, MOV (iPhone) y WEBM, validados por la firma del archivo; máximo `VIDEOS_MAX_SIZE_MB` (200 MB).
- Se guardan en el almacenamiento privado (`videos/{clientId}/…`) y se reproducen con **enlaces firmados de
  corta duración** (HMAC, 3 h): `<video>` no puede enviar el JWT y el token no debe ir en URLs.
  El streaming admite peticiones `Range` (206), necesarias para avanzar en el vídeo y para Safari/iOS.
- Al borrar un cliente se borran sus vídeos. Detrás de un proxy (nginx) sube `client_max_body_size` a 210m.
- Vídeos, fotos de progreso y fotos del cuestionario se sirven con `Cache-Control: private, no-store`: no se quedan
  en la caché del navegador al cerrar sesión (la app guarda en memoria las fotos ya vistas durante la sesión).

## Notificaciones push (PWA)

Web Push estándar (VAPID + cifrado `aes128gcm`, RFC 8291/8292), sin servicios de terceros de pago:
funciona con Chrome/Edge/Firefox en Android y escritorio y con Safari en iPhone/iPad (iOS 16.4+ con la
app **instalada** en la pantalla de inicio). Las claves VAPID se generan la primera vez y se guardan en
`app_settings`; en producción se pueden fijar con `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`.

| Evento | Destinatario | Al tocarla abre |
|---|---|---|
| Vídeo de técnica del cliente | Entrenador | Vídeos del cliente |
| Corrección de técnica / vídeo de ejemplo | Cliente | Técnica |
| El entrenador escribe | Cliente | Mensajes |
| Un cliente escribe | Entrenador | Conversación del cliente |
| Cobro pendiente / recordatorio de pago vencido (días 1, 3, 7 y 14) | Cliente | Suscripción y pagos |
| Pago recibido | Entrenador | Cobros del cliente |
| Toca revisión | Cliente | Seguimiento |
| Seguimiento enviado | Entrenador | Seguimientos |
| Feedback del seguimiento | Cliente | Seguimiento |

Se envían después del commit y en segundo plano (no retrasan la petición). Las suscripciones caducadas
(404/410) se borran solas; al cerrar sesión el dispositivo se desvincula de la cuenta.

Solo se aceptan y se usan suscripciones de los servicios push de los navegadores (`PushEndpoints`): FCM
(`fcm.googleapis.com`, `jmt17.google.com`), Apple (`*.push.apple.com`), Mozilla (`*.push.services.mozilla.com`) y
Windows (`*.notify.windows.com`), por https y en el puerto 443. Así el servidor nunca hace peticiones a otras
direcciones (SSRF). Una suscripción guardada antes con otro host no se borra, pero no se le envía nada.

## Inicio de sesión y sesiones

- **Intentos limitados**: 5 contraseñas fallidas por usuario o 20 por IP en 15 minutos bloquean el login (429 con
  «Demasiados intentos fallidos. Espera N minutos…»), aunque la contraseña sea la buena. Entrar bien pone a cero el
  contador del usuario (no el de la IP). Cuentan también las contraseñas mal escritas al cambiarla o al crear una
  passkey. Las passkeys y «¿Has olvidado tu contraseña?» siguen funcionando durante el bloqueo. Los contadores
  están en memoria (una instancia; se reinician al arrancar). Cada intento cuenta como fallo desde que llega,
  antes de comprobar la contraseña, así que muchas peticiones a la vez tampoco pasan del límite; si la contraseña
  es buena se descuenta. Las cuentas que existen nunca se olvidan para hacer sitio (los usuarios inventados van
  aparte, con tope), así que llenar la memoria de nombres falsos no desbloquea una cuenta.
- **Una contraseña nueva cierra las sesiones**: cambiarla, restablecerla con el enlace, activar la cuenta o que el
  entrenador le genere una contraseña temporal sube `users.token_version`; el JWT lleva esa versión (`tv`) y el filtro rechaza (401)
  los emitidos antes. Quien la cambia en *Ajustes* recibe una sesión nueva en la respuesta y sigue dentro; el resto
  de dispositivos vuelve al login. Los tokens emitidos antes de esta versión (sin `tv`) valen como versión 0 hasta la
  siguiente contraseña nueva.
- **IP del cliente**: `request.getRemoteAddr()` con `server.forward-headers-strategy=native` (ver *Proxy inverso*);
  una `X-Forwarded-For` escrita por el navegador no cambia la IP. Los límites por IP (login, solicitudes,
  recuperar contraseña, errores de la app) guardan como mucho 10.000 IPs cada uno y cuentan las IPv6 por su
  red /64 (cambiar de dirección dentro de ella no da intentos nuevos).

## Passkeys (Face ID, huella, Windows Hello)

WebAuthn con credenciales *discoverable* y verificación de usuario obligatoria (Yubico `webauthn-server-core`).
Para crear una passkey hay que escribir la contraseña actual (`POST /api/passkeys/register/options` con
`{ "password" }`): una sesión robada no basta para añadir una llave a la cuenta.
Tras entrar con contraseña la app ofrece crear una passkey; después se entra con el botón
«Entrar con Face ID / huella» o desde el autocompletado del campo usuario. Cada usuario gestiona sus
passkeys en *Perfil* (cliente) o *Ajustes* (entrenador). En producción hay que configurar el dominio:
`WEBAUTHN_RP_ID=adrifit.es` y `WEBAUTHN_ORIGINS=https://adrifit.es` (requiere https).

## Tareas programadas

Cada día (`JOBS_DAILY_CRON`, por defecto 06:00 hora de España, `Europe/Madrid`) se ejecuta:
1. **Renovaciones**: cada suscripción activa cuyo periodo ha vencido genera el cobro del periodo siguiente;
   si el cliente la canceló, se cierra sin cobrar. Los periodos se cuentan siempre desde la fecha de inicio
   (31 ene → 28/29 feb → 31 mar → 30 abr…), y cada periodo se cobra una sola vez (índice único en
   `payments(subscription_id, period_start)`). Cada suscripción se renueva en su propia transacción: si una
   falla, se registra en el log y el resto sigue.
2. **Revisiones**: crea una tarea de revisión para el entrenador y envía un recordatorio al cliente
   cuando le toca revisión según la frecuencia de su plan. Dar feedback a su seguimiento la completa.
3. **Recordatorios de pago**: notificación push a los clientes con cobros vencidos (días 1, 3, 7 y 14).
4. **Plazos de conservación (RGPD)** (`RetentionService`): borra las solicitudes sin cliente (con su cuestionario y sus
   fotos) y las copias de los emails pasados `RETENTION_LEADS_MONTHS` / `RETENTION_EMAILS_MONTHS`, y crea una tarea para
   que el entrenador borre a los ex-clientes sin suscripción desde hace `RETENTION_FORMER_CLIENTS_MONTHS` (una vez por cliente).

El entrenador también puede lanzarlas desde la app (`POST /api/jobs/daily/run`). Nunca se ejecutan dos a la vez
(bloqueo en memoria y, en PostgreSQL, un *advisory lock* para varias instancias): si ya hay una en marcha, la
programada se salta y la manual responde 409. Si un paso falla, los siguientes se ejecutan igual (los
recordatorios salen aunque falle una renovación) y la respuesta lo indica en `errors`.

Todas las fechas de negocio («hoy», vencimientos, recordatorios) son de España (`Europe/Madrid`), sea cual sea
la zona horaria del servidor: los servicios usan el `Clock` de `ClockConfig`.

## Configuración (variables de entorno)

| Variable | Defecto | Descripción |
|---|---|---|
| `DB_URL` / `DB_USERNAME` / `DB_PASSWORD` | `jdbc:postgresql://localhost:5432/adrifit` / `adrifit` / *(sin valor)* | Base de datos |
| `SERVER_PORT` | `8080` | |
| `LOG_FORMAT` | *(vacío: texto legible)* | `ecs` en producción: cada línea del log es un JSON (nivel, mensaje, traza, `requestId`, ruta, usuario) que Cloudflare y AWS CloudWatch leen y filtran por nivel (`log.level` = `ERROR`). El `requestId` es el CF-Ray de Cloudflare o el X-Amzn-Trace-Id de AWS, y vuelve al navegador en la cabecera `X-Request-Id` |
| `LOG_ENVIRONMENT` | (vacío) | Nombre del entorno en los logs JSON (`produccion`, `pruebas`…) |
| `JWT_SECRET` | *(aleatoria en cada arranque)* | **Obligatoria en producción** (Base64, 256+ bits) |
| `TRAINER_USERNAME` / `TRAINER_EMAIL` / `TRAINER_PASSWORD` | `trainer` / `trainer@adrifit.com` / *(aleatoria, en el log)* | Primer entrenador (solo si no existe) |
| `DEMO_PASSWORD` | *(aleatoria, en el log)* | Clientes de demo del perfil `local` |
| `JWT_EXPIRATION_MS` | `86400000` | 24 h |
| `CORS_ALLOWED_ORIGINS` | `http://localhost:[*],http://127.0.0.1:[*]` | Orígenes del frontend |
| `PUBLIC_URL` | `http://localhost:4200` | URL del frontend (enlaces de los emails) |
| `STORAGE_BASE_DIR` | `uploads` | Carpeta de los ficheros subidos (fotos, analíticas, vídeos) cuando no se usa S3 |
| `STORAGE_S3_BUCKET` | — | Con el perfil `s3` (`SPRING_PROFILES_ACTIVE=s3`), bucket privado de S3 donde van los ficheros. Las credenciales salen del rol de la instancia EC2 (o de `AWS_*` / `~/.aws`) |
| `STORAGE_S3_REGION` | región por defecto de AWS | Región del bucket, si no es la de `AWS_REGION` o la de la instancia |
| `STORAGE_S3_ENDPOINT` | — (AWS) | Servicio compatible con S3 en vez de AWS, p. ej. Hetzner Object Storage `https://fsn1.your-objectstorage.com` (con `STORAGE_S3_REGION=fsn1` y las claves en `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY`) |
| `STORAGE_S3_PATH_STYLE` | `false` | `true` si el servicio quiere el bucket en la ruta (`https://host/bucket/clave`) en vez de en el nombre del host |
| `MAIL_MODE` | `test` | `test` o `smtp` |
| `MAIL_FROM`, `MAIL_HOST`, `MAIL_PORT`, `MAIL_USERNAME`, `MAIL_PASSWORD` | | SMTP |
| `PAYMENTS_MODE` | `transfer` (`test` en perfil `local`) | `transfer`: solo transferencia (sin pasarela). `test`: tarjeta y Bizum simulados, solo en los perfiles `local` y `test` (en otro perfil la app no arranca) |
| `JOBS_DAILY_CRON` | `0 0 6 * * *` | Tareas diarias |
| `LEADS_NOTIFY_EMAIL` | (vacío) | Email que recibe los avisos de solicitudes nuevas |
| `BUG_REPORTS_EMAIL` | (vacío) | Email(s), separados por comas, que reciben los «Reportar un error» de la app (con la pantalla, el dispositivo, el último error y la captura si la hay). Vacío = solo quedan en el log |
| `VIDEOS_MAX_SIZE_MB` | `200` | Tamaño máximo de un vídeo de técnica |
| `PUSH_ENABLED` | `true` | Notificaciones push |
| `PUSH_SUBJECT` | `mailto:hola@adrifitt.app` | Contacto VAPID |
| `VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY` | generadas y guardadas en BD | Claves Web Push |
| `WEBAUTHN_RP_ID` | `localhost` | Dominio de las passkeys |
| `WEBAUTHN_ORIGINS` | `http://localhost:4200,http://localhost:4300` | Orígenes permitidos |
| `FORWARD_HEADERS_STRATEGY` | `native` | IP y https del cliente desde las cabeceras `X-Forwarded-*` del proxy de confianza (`none` = ignorarlas) |
| `TRUSTED_PROXIES` | (vacío) | Proxies de confianza además de las IP privadas y locales (expresión regular) |
| `SEED_DEMO_DATA` | `false` (`true` en perfil `local`) | Datos de demo |
| `FOODS_CSV` | `classpath:foods/alimentos_espana.csv.gz` | Fichero de la base de alimentos que carga `V17` la primera vez (`classpath:`, `file:` o ruta, gzip o no; `none` = vacía). Ver [`tools/foods/README.md`](tools/foods/README.md) |
| `FOODS_DATA_DATE` | `2026-10-07` | Fecha del extracto de Open Food Facts (se muestra en `/datos-alimentos`) |
| `LEGAL_OWNER_NAME` / `LEGAL_TAX_ID` / `LEGAL_ADDRESS` / `LEGAL_EMAIL` / `LEGAL_PHONE` | (vacío) | **Obligatorias en producción**: responsable del tratamiento en las páginas legales |
| `LEGAL_PRIVACY_VERSION` | `2026-11` | Versión de los textos legales. Súbela al cambiarlos: todos los clientes deberán aceptar la nueva |
| `LEGAL_HOSTING_PROVIDER` / `LEGAL_EMAIL_PROVIDER` | Hetzner (Alemania, UE) / Brevo (Francia, UE) | Encargados del tratamiento que cita la política de privacidad |
| `LEGAL_MINIMUM_AGE` | `18` | Edad mínima para enviar el cuestionario |
| `RETENTION_LEADS_MONTHS` | `12` | Meses tras los que se borran las solicitudes que no llegaron a ser clientes (0 = nunca) |
| `RETENTION_EMAILS_MONTHS` | `12` | Meses tras los que se borran las copias de los emails enviados (0 = nunca) |
| `RETENTION_FORMER_CLIENTS_MONTHS` | `12` | Meses sin suscripción tras los que se avisa al entrenador para borrar un ex-cliente (0 = nunca) |

## API (resumen)

Todas las rutas protegidas requieren `Authorization: Bearer <token>`.

| Módulo | Entrenador | Cliente |
|---|---|---|
| Auth | `POST /api/auth/login`, `GET /api/auth/me`, `POST /api/auth/change-password` (devuelve la sesión nueva) | ídem |
| Clientes | `GET/POST /api/clients`, `GET/PUT/DELETE /api/clients/{id}`, `POST /api/clients/{id}/reset-password` | `GET /api/clients/me` |
| Suscripciones | `PUT /api/clients/{id}/subscription`, `PATCH …/subscription/status`, `GET …/subscription(/history)` | `GET /api/subscriptions/me(/history)`, `POST …/me/change-plan`, `…/me/cancel`, `…/me/resume` |
| Cobros | `GET/POST /api/payments`, `GET /api/payments/summary`, `POST /api/payments/{id}/cash|transfer|cancel|refund` | `GET /api/payments/me`, `POST /api/payments/me/{id}/transfer-sent`, `POST /api/payments/me/{id}/card|bizum` (solo con pasarela) · ambos: `GET /api/payments/methods`, `GET /api/payments/bank-details` |
| Mensajes | `GET /api/messages/conversations`, `GET/POST /api/messages/clients/{id}`, `…/read`, `GET /api/messages/unread-count` | `GET/POST /api/messages/me`, `POST …/me/read`, `GET …/me/unread-count` |
| Workout log | `GET /api/clients/{id}/workout-logs(/progress)` | `GET /api/workout-logs/me/days`, `…/me/template?dayNumber=`, CRUD `/api/workout-logs/me`, `…/me/progress` |
| Fotos | `GET /api/clients/{id}/photos`, `PATCH /api/photos/{id}/comment` | `POST/GET /api/photos/me`, `DELETE /api/photos/me/{id}`; contenido: `GET /api/photos/{id}/content` |
| Tareas y revisiones | CRUD `/api/tasks`, `PATCH …/{id}/complete|reopen`, `GET /api/reviews/schedule`, `POST /api/jobs/daily/run` | — |
| Emails | `GET/POST /api/emails`, `GET /api/emails/{id}` | — |
| Reseñas | `GET /api/testimonials`, `PATCH /api/testimonials/{id}/visibility` | `GET/POST/DELETE /api/testimonials/me` · público: `GET /api/public/testimonials` |
| Vídeos demostrativos | `GET/POST /api/exercise-videos` (POST multipart: `file`, `exerciseName`, `durationSeconds`; sustituye el que tuviera), `DELETE /api/exercise-videos/{id}` | `GET /api/exercise-videos/{id}/link` (solo ejercicios de su rutina activa) · ambos: `GET /api/exercise-videos/{id}/stream` (enlace firmado) |
| Privacidad (RGPD) | — | `GET /api/privacy/me`, `POST /api/privacy/me/accept`, `POST /api/privacy/me/deletion-request`, `GET /api/privacy/me/export` (ZIP) · público: `GET /api/public/legal` |
| Solicitudes | `GET /api/leads(?status=)`, `GET /api/leads/counts`, `GET /api/leads/{id}`, `POST …/{id}/questionnaire|reject|approve|resend-activation`, `PATCH …/{id}/note`, `DELETE …/{id}`, `GET /api/clients/{id}/questionnaire` | público: `POST /api/public/leads`, `GET/POST /api/public/questionnaire/{token}`, `GET/POST /api/public/activation/{token}` |
| Vídeos de técnica | `GET /api/videos(?pending=true)`, `GET /api/videos/counts`, `GET/POST /api/clients/{id}/videos`, `PATCH /api/videos/{id}/feedback`, `DELETE /api/videos/{id}` | `GET/POST /api/videos/me`, `POST /api/videos/me/seen`, `DELETE /api/videos/{id}` (los suyos) · ambos: `GET /api/videos/{id}/link` → `…/stream?exp&sig` |
| Push | `GET /api/push/public-key`, `GET /api/push/status`, `POST /api/push/subscriptions(/remove)`, `POST /api/push/test` | ídem |
| Passkeys | `GET /api/passkeys`, `POST /api/passkeys/register/options` (con `{ password }`) y `…/register/finish`, `DELETE /api/passkeys/{id}` · login: `POST /api/auth/passkey/options|finish` | ídem |
| Paneles | `GET /api/dashboard/trainer`, `GET /api/dashboard/business` | `GET /api/dashboard/client` |
| Alimentos | `GET /api/foods/search?q=&supermarket=&limit=` (mientras se escribe), `GET /api/foods/supermarkets`, `POST /api/foods/macros`, `POST /api/trainer/diets/{id}/macros(?overwrite=true)` | — · público (ODbL): `GET /api/public/foods/dataset` (`.zip` con el CSV y LEEME.txt), `GET /api/public/foods/dataset/info` |
| Rutinas, dietas, planes, seguimientos, analíticas | endpoints existentes (`/api/workouts`, `/api/trainer/diets`, `/api/plans`, `/api/reports`, `/api/analyses`) | ídem en su versión de cliente |

Errores: `{ status, error, message, path, fieldErrors }` — 400 validación, 401 sin sesión, 402 pago rechazado,
403 sin permiso o funcionalidad no incluida en el plan, 404, 409 regla de negocio, 413 archivo demasiado grande,
429 demasiados intentos de contraseña.
