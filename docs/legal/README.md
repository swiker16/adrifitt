# Cumplimiento legal (RGPD, LOPDGDD, LSSI)

Lo que hace la aplicación y lo que tiene que hacer el responsable (Adri) fuera de ella para abrir AdriFitt a
clientes reales. **No es asesoramiento jurídico**: conviene que un abogado o gestor revise los textos antes de abrir.

| Documento | Para qué |
|---|---|
| [Checklist de despliegue](#checklist-antes-de-abrir-a-clientes-reales) | Lo que falta configurar o firmar antes del primer cliente real |
| [Registro de actividades de tratamiento](registro-actividades-tratamiento.md) | Obligatorio (art. 30 RGPD) al tratar datos de salud |
| [Encargados del tratamiento](encargados-del-tratamiento.md) | Proveedores con acceso a datos y contrato del soporte técnico |
| [Protocolo de brechas de seguridad](protocolo-brechas.md) | Qué hacer si hay un incidente (72 h para avisar a la AEPD) |
| [Clientes existentes e importación](clientes-existentes.md) | Cómo dar de alta a los clientes que ya tiene Adri |

## Lo que hace la aplicación

| Requisito | Dónde |
|---|---|
| Política de privacidad, aviso legal y política de cookies (art. 13 RGPD, art. 10 LSSI) | `/privacidad`, `/aviso-legal`, `/cookies` (`adrifit-frontend/src/app/features/legal`). Datos del responsable desde `LEGAL_*` |
| Consentimiento en la solicitud con enlace a la política, guardado con fecha y versión | `/empezar` → `leads.consent_at`, `leads.privacy_version` |
| Consentimiento explícito de datos de salud en el cuestionario (art. 9.2.a) | `/cuestionario/…` → `leads.health_consent_at` |
| Aceptación de la política y del consentimiento de salud dentro de la app, con versión; se vuelve a pedir si cambia la versión | `/aceptar-privacidad` + `privacyGuard` → `users.privacy_version`, `privacy_accepted_at`, `health_consent_at` |
| Solo mayores de 18 (configurable) | El cuestionario rechaza fechas de nacimiento de menores (`LEGAL_MINIMUM_AGE`) |
| Derecho de acceso y portabilidad (art. 15 y 20) | *Ajustes → Privacidad y datos → Descargar mis datos*: ZIP con `datos.json` y todos los archivos |
| Derecho de supresión (art. 17) | *Ajustes → Eliminar mi cuenta*: tarea de prioridad alta al entrenador con el plazo de un mes + emails. El entrenador borra el cliente desde su ficha y se le avisa |
| Retirar el consentimiento de la reseña pública (art. 7.3) | *Reseña → Retirar mi reseña de la web* |
| Supresión completa al borrar un cliente | Todos los módulos (`ClientDeletedEvent`), incluidas sus solicitudes (también las anteriores con su email), cuestionarios, fotos del cuestionario y los emails que se le enviaron |
| Minimización en los avisos al entrenador | Los emails internos (nueva solicitud, cuestionario, supresión) solo llevan el nombre; contacto, objetivo y salud se ven en la app |
| Plazos de conservación (art. 5.1.e) | Tarea diaria `RetentionService`: solicitudes sin cliente y copias de emails a los 12 meses; aviso al entrenador para borrar ex-clientes a los 12 meses de la baja (`RETENTION_*`) |
| Copias de seguridad cifradas y con plazo | `deploy/scripts/backup.sh`: base de datos cifrada (AES-256) y archivos cada noche en un bucket privado, 30 días (`BACKUP_KEEP_DAYS`) |
| Fotos del seguimiento subidas pero no enviadas | Se suben en segundo plano mientras el cliente rellena el seguimiento; si no lo envía, se borran con su archivo a las 24 h (tarea horaria `ReportPhotoUploadService.cleanUp`) y al borrar el cliente |
| Sin transferencias innecesarias a terceros | Fuentes e iconos servidos desde nuestro dominio (sin Google Fonts), sin analítica ni cookies de terceros, catálogo de alimentos local |
| Seguridad (art. 32) | HTTPS, bcrypt, tokens con hash, límites de intentos, sesiones que caducan, almacenamiento privado, CSP, emails enmascarados en los logs |

## Checklist antes de abrir a clientes reales

**Configuración (variables de entorno del backend)**

- [ ] `LEGAL_OWNER_NAME`, `LEGAL_TAX_ID`, `LEGAL_ADDRESS`, `LEGAL_EMAIL` (y `LEGAL_PHONE` si se quiere): mientras falten, las páginas
      legales muestran un aviso y el backend escribe un *warning* al arrancar.
- [ ] `LEGAL_HOSTING_PROVIDER` y `LEGAL_EMAIL_PROVIDER` si no se usa Hetzner y Brevo (son los valores por defecto).
- [ ] Servidor y Object Storage de Hetzner en una ubicación de la UE (Núremberg `nbg1` o Falkenstein `fsn1`). Guía:
      [`deploy/README.md`](../../deploy/README.md).
- [ ] Buckets **privados** (los de Hetzner lo son por defecto): ni el de archivos ni el de copias con acceso público.
- [ ] Logs: rotación de Docker ya configurada en `deploy/docker-compose.yml` (menos de 3 meses, como dice la política).
- [ ] `BACKUP_PASSPHRASE` puesta y guardada fuera del servidor: copias cifradas cada noche, 30 días (un cliente borrado
      desaparece de las copias al caducar).
- [ ] `LANG=C.UTF-8` (o `es_ES.UTF-8`) en el entorno del servicio o del contenedor: sin un locale UTF-8, Java lee mal las
      tildes de las variables de entorno y el nombre o la dirección del responsable saldrían con caracteres raros.
- [ ] `MAIL_MODE=smtp` y `PAYMENTS_MODE=transfer` (el modo `test` de emails escribe enlaces en el log).
- [ ] Cabecera `Content-Security-Policy: frame-ancestors 'none'` y HTTPS en el proxy (ver `adrifit-frontend/README.md`).

**Papeleo del responsable (Adri)**

- [ ] Completar y firmar el [registro de actividades de tratamiento](registro-actividades-tratamiento.md) y guardarlo.
- [ ] Aceptar y guardar el contrato de encargo de Hetzner (consola de Hetzner → datos de la cuenta → *Data processing* /
      AVV) y guardar el DPA de Brevo (parte de sus condiciones).
- [ ] Firmar el contrato de encargado con quien mantiene la app (Iker), plantilla en
      [encargados-del-tratamiento.md](encargados-del-tratamiento.md#contrato-de-encargo-de-tratamiento-soporte-técnico).
- [ ] Revisar con el gestor o un abogado el apartado de contratación del aviso legal: que los precios de la web incluyan IVA, y
      cómo recoger la petición expresa del cliente de empezar antes de que acaben los 14 días de desistimiento (p. ej. una casilla
      al activar la cuenta), necesaria para poder descontar la parte del servicio ya prestado (art. 98.8 y 108 TRLGDCU).
- [ ] Revisar con el gestor cómo se emiten y
      conservan las facturas: **la app borra los cobros al borrar un cliente**, así que las facturas tienen que estar en la
      contabilidad (fuera de la app) durante los plazos legales (4–6 años).
- [ ] Usar para los avisos de la app un correo profesional con contrato de encargado (Google Workspace, Microsoft 365…) en
      lugar de un Gmail personal, o al menos saber que ese buzón recibe los nombres de clientes y solicitantes.
- [ ] Leer el [protocolo de brechas](protocolo-brechas.md) y saber dónde está.
- [ ] Atender cada tarea *«Solicitud de supresión de datos (RGPD)»* y *«Plazo de conservación cumplido (RGPD)»* que aparezca.

**Si cambian los textos legales**

Edita `adrifit-frontend/src/app/features/legal/legal-page.html`, actualiza `LEGAL_TEXTS_DATE` en `legal-page.ts` y sube
`LEGAL_PRIVACY_VERSION` (backend): todos los clientes tendrán que aceptar la nueva versión al abrir la app.
