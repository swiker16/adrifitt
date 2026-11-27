# AdriFitt Frontend

Aplicación web (PWA instalable en móvil, tablet y escritorio) de la plataforma de entrenamiento personal.
Angular 20 · componentes standalone · signals · Angular Material (iconos) · SCSS.

## Requisitos

- Node 20+ y npm
- Backend en marcha en `http://localhost:8080` (ver `../adrifit-backend/README.md`)

## Desarrollo

```bash
npm install
npm start          # ng serve → http://localhost:4200
```

`ng serve` redirige `/api` al backend mediante `proxy.conf.json`, así que no hay problemas de CORS.
La URL de la API se define en `src/environments/environment*.ts` (`/api` por defecto: mismo dominio
detrás de un proxy inverso en producción).

## Build de producción

```bash
npm run build      # dist/adrifit-frontend/browser
```

La build de producción incluye el **service worker** (`ngsw-config.json`): la app se puede instalar
(“Añadir a pantalla de inicio”) y arranca sin conexión. De la API solo guarda datos públicos sin token
(`/api/public/testimonials` y `/api/public/foods/dataset/info`): nunca los planes (`/api/plans`) ni las páginas con
token (cuestionario, activación, contraseña). Al cerrar sesión se vacían esas cachés (`core/pwa/api-cache.ts`) y se
olvidan las fotos que la app guardaba en memoria; la API envía datos, fotos y vídeos con `no-store`, así que la
caché del navegador no guarda nada de la sesión.

La app deja hacer zoom (pellizcar), también instalada; los campos usan 16 px en pantallas táctiles para que el
iPhone no amplíe al escribir.

Para probar la PWA completa en local (service worker, notificaciones push, instalación):

```bash
npm run start:pwa   # build + http://localhost:4300 con proxy de /api a :8080 (API_PORT para cambiarlo)
```

`ng serve` no activa el service worker, así que las notificaciones solo funcionan con la build.

### Content-Security-Policy

`src/index.html` lleva una política para todo (scripts, conexiones, estilos y fuentes solo del propio dominio,
imágenes `blob:`/`data:`/https, vídeos `blob:`, marcos solo propios o `blob:` para ver los PDF dentro de la página, service worker, sin `<object>`), y la build de producción añade otra
solo para scripts (`security.autoCsp` en `angular.json`): los scripts en línea de `index.html` se permiten por su
hash. Ese script tiene que ir **en una sola línea** (en una copia de Windows los saltos de línea pasan a CRLF y el
hash que calcula Angular deja de coincidir con el que comprueba el navegador). Si algún día se añade un dominio
externo (imágenes, API, analítica…), hay que añadirlo a la política de `index.html`. En producción, el proxy puede
añadir además la cabecera `Content-Security-Policy: frame-ancestors 'none'` (no funciona en `<meta>`) para que nadie
pueda meter la app en un iframe.

Las fuentes (Inter, Sora y Material Icons) van incluidas en la app desde los paquetes npm `@fontsource/inter`,
`@fontsource/sora` y `material-icons` (`@font-face` al principio de `src/styles.scss`), sin pedir nada a Google
Fonts ni a ningún otro dominio externo: así no se envía la IP de cada visitante a terceros sin consentimiento (RGPD).
No vuelvas a enlazar fuentes de un CDN.

### Clientes nuevos: solicitud → cuestionario → activación

- **`/empezar`**: formulario «Quiero empezar» (los botones «Empezar ahora» y «Empezar con …» de la web llevan
  aquí, con el plan preseleccionado). El login enlaza «Solicita tu plaza».
- **Solicitudes** (menú del entrenador, con aviso): pendientes, esperando cuestionario, aceptadas y rechazadas.
  Detalle con contacto (email, teléfono, WhatsApp), objetivo, línea de tiempo, cuestionario, nota privada y
  acciones: enviar/reenviar cuestionario, rechazar, aceptar con plan y precio, reenviar activación, borrar.
- **`/cuestionario/:token`**: cuestionario en 5 pasos con validación por paso y borrador guardado en el dispositivo.
- **`/activar/:token`**: el cliente aceptado elige su contraseña y entra en la app.
- Ficha del cliente → pestaña **Cuestionario** con sus respuestas.

### Descargar la app (instalar la PWA)

- **Enlace para compartir:** `https://<tu-dominio>/app` (también `/descargar`). Página con el logo, ventajas, botón
  de instalar, pasos para iPhone/Android y un **QR** si se abre en un ordenador. Ideal para WhatsApp o la bio de Instagram.
- **Android / Chrome / Edge:** un toque abre el diálogo nativo de instalación (`beforeinstallprompt`, capturado en
  `index.html` antes de arrancar). El manifest incluye capturas para el diálogo enriquecido de Android.
- **iPhone / iPad:** Apple no permite instalar desde la web con un botón; se muestran los pasos (Compartir →
  «Añadir a pantalla de inicio»). En iPhone es necesario instalarla para recibir notificaciones.
- Dónde aparece: login («Descargar la app en el móvil»), landing (menú, portada y pie), aviso tras entrar en el
  móvil, menú lateral («Instalar la app»), *Perfil*/*Ajustes* (con el enlace para copiar o compartir) y el email de
  bienvenida. Al crear un cliente, «Copiar mensaje para WhatsApp» incluye enlace, usuario y contraseña.
- Una vez instalada (modo *standalone*) todo lo relacionado con instalar se oculta.

### Modo claro / oscuro

Selector **Claro · Auto · Oscuro** en el menú lateral (también en el menú del móvil), en *Perfil* /
*Ajustes* y un botón en la web pública y el login. *Auto* sigue la preferencia del dispositivo en vivo.
La elección se guarda en el navegador y se aplica antes de cargar la app (sin destello blanco).

Cómo funciona: `ThemeService` pone `<html data-theme="light|dark">` y `styles.scss` redefine los tokens
en `html[data-theme='dark']`. Para estilos nuevos usa siempre tokens (`--surface`, `--text`, `--border`,
`--success-fg`…); sobre superficies que son oscuras en ambos temas usa `--on-dark-1…4`, y para chips
seleccionados oscuros `--inverse`.

### Marca

Logo en `public/brand/` (cabecera, login, landing, emails) y en `public/icons/` (iconos de la PWA,
*maskable* y Apple); `favicon.ico` con varios tamaños. Los PDF usan `adrifit-backend/src/main/resources/branding/logo.png`.

### Vídeos de técnica

- Cliente: menú **Técnica** (o el icono de cámara junto a cada ejercicio de *Mi rutina*). En el móvil
  permite **grabar** con la cámara trasera o elegir de la galería; muestra la vista previa y el progreso de subida.
- Entrenador: **Vídeos de técnica** con la bandeja *Por corregir*, filtro por cliente, corrección escrita y
  «Enviar vídeo a un cliente» para mandar ejemplos.
- El reproductor pide el enlace firmado solo al pulsar play (la lista no descarga vídeos) y ofrece descargarlo
  si el navegador no soporta el formato (p. ej. HEVC de iPhone en algunos PC).

### Notificaciones y passkeys

- Al entrar, la app ofrece **crear una passkey** (Face ID / Touch ID, huella en Android, Windows Hello)
  y después **activar las notificaciones**. «Ahora no» lo vuelve a preguntar en 7 días; «No volver a
  preguntar» lo oculta en ese dispositivo. Todo se gestiona luego en *Perfil* (cliente) o *Ajustes* (entrenador).
- En el login: botón «Entrar con Face ID / huella» y passkeys en el autocompletado del campo usuario.
- **iPhone/iPad**: las notificaciones web requieren iOS 16.4+ y abrir AdriFitt desde la pantalla de inicio;
  la app lo explica si se abre desde Safari.
- Passkeys y push necesitan **https** en producción (en `localhost` funcionan sin él).

## Estructura

```
src/app
├── core           auth (JWT), guards, interceptor, servicios HTTP por módulo, push, passkeys
├── shared         modelos (contratos de la API), componentes (gráficos SVG, imagen autenticada, buscador de
│                  alimentos `app-food-combobox`), utilidades
├── layouts        layout de entrenador y de cliente (menú lateral, badges, barra inferior móvil)
└── features
    ├── landing    web pública: planes y reseñas de clientes
    ├── public     páginas sin login: solicitud, cuestionario, activación, contraseña, /datos-alimentos
    ├── auth       login
    ├── trainer    dashboard, negocio, clientes, mensajes, revisiones y tareas, seguimientos,
    │              vídeos de técnica, analíticas, rutinas, dietas, planes, cobros, emails, reseñas, ajustes
    └── client     panel, rutina, registrar entreno, técnica (vídeos), dieta, seguimiento, progreso,
                   fotos, analíticas, mensajes, suscripción y pagos, reseña, perfil
```

## Alimentos de las dietas

El editor de dietas busca los alimentos **mientras se escribe** (desde 2 letras) en la base de alimentos
del backend (productos de Open Food Facts vendidos en España, licencia ODbL; nunca se consulta Open Food
Facts desde la app). Al elegir un producto se copian su nombre, marca y supermercado, se proponen 100 g y
las kcal y macros se calculan al momento y con cada cambio de cantidad, también en las alternativas. El
filtro «Buscar alimentos en» se recuerda en el dispositivo (`adrifit_food_super`). La página pública
`/datos-alimentos` explica el origen de los datos y permite descargarlos (ODbL).

## Usuarios de prueba (backend con perfil `local`)

| Usuario | Rol |
|---|---|
| `trainer` | Entrenador |
| `cliente` | Cliente Premium (chat, PDF, revisión semanal) |
| `carlos` | Cliente Básica con un pago vencido |

No hay contraseñas en el repositorio: el backend usa `TRAINER_PASSWORD` y `DEMO_PASSWORD` (en su `.env`)
o genera unas aleatorias y las muestra una sola vez en su log al crear los usuarios.

Pagos en **modo test**: tarjeta `4242 4242 4242 4242` (aprobada), `4000 0000 0000 0002` (rechazada),
Bizum con cualquier móvil salvo `600 000 000` (rechazado). Los emails se guardan en *Emails* (no se envían).
