# Encargados del tratamiento (art. 28 RGPD)

Proveedores que tratan datos personales por cuenta del responsable. Cada uno necesita un contrato (o unas condiciones
aceptadas) con las cláusulas del art. 28.3. Si cambia alguno, actualiza esta lista, la política de privacidad
(`LEGAL_HOSTING_PROVIDER` / `LEGAL_EMAIL_PROVIDER`) y el registro de actividades.

| Proveedor | Qué hace | Datos | Ubicación | Contrato |
|---|---|---|---|---|
| Hetzner Online GmbH | Servidor (Hetzner Cloud), base de datos, logs y copias en el servidor; archivos y copias en Object Storage | Todos los de la app | Alemania (Falkenstein), UE | Contrato de encargo (DPA / *Auftragsverarbeitungsvertrag*) que se acepta en la cuenta de Hetzner: accounts.hetzner.com/account/dpa (se indican los tipos de datos, incluidos datos de salud, y los interesados) |
| Amazon Web Services EMEA SARL (SES), o el proveedor SMTP elegido | Envío de emails | Email, nombre, contenido del email | Región UE elegida | AWS GDPR DPA, incluido en los AWS Service Terms (AWS Artifact); o el DPA del proveedor elegido |
| Servicios push del navegador (Google FCM, Apple Push, Microsoft WNS, Mozilla autopush) | Entregar las notificaciones si el cliente las activa | Identificador del dispositivo; el contenido va cifrado (Web Push, RFC 8291) | Puede ser fuera de la UE | Condiciones del navegador del usuario; DPF / cláusulas tipo |
| [Nombre del soporte técnico: Iker Francos] | Desarrollo, despliegue y mantenimiento de la app | Acceso técnico a todos los datos cuando hace falta | España | Contrato de encargo (abajo) |
| Proveedor del buzón de correo del entrenador [p. ej. Google, si es Gmail] | Recibe los avisos internos de la app | Solo el nombre del cliente o solicitante (sin contacto ni salud) | Según el proveedor | Condiciones del proveedor; mejor un correo profesional con DPA (Google Workspace, Microsoft 365) |
| [Gestoría, si la hay] | Contabilidad y facturación | Datos de facturación | España | Contrato de encargo de la gestoría |
| Cloudflare (solo si se usa como DNS/proxy) | DNS, proxy y protección | IP y peticiones HTTP (con proxy activado) | Global | Cloudflare DPA (en su panel) |

> Si solo se usa Cloudflare como **DNS** (sin proxy, nube gris), no trata datos de los clientes. Con el proxy activado (nube
> naranja) sí, y habría que añadirlo a la política de privacidad.

---

## Contrato de encargo de tratamiento (soporte técnico)

> Plantilla breve con las cláusulas del art. 28.3 RGPD. Revísala con un abogado si quieres más detalle.

**Reunidos**

De una parte, [nombre de Adri], con NIF [ ] y domicilio en [ ] (en adelante, el **Responsable**).
De otra, [Iker Francos], con NIF [ ] y domicilio en [ ] (en adelante, el **Encargado**).

**1. Objeto.** El Encargado desarrolla, despliega y mantiene la aplicación AdriFitt del Responsable. Para ello puede necesitar
acceder a los datos personales de clientes y solicitantes (identificativos, contacto, salud, entrenamiento, pagos y
comunicaciones), solo durante el tiempo necesario para prestar ese servicio.

**2. Instrucciones.** El Encargado tratará los datos únicamente siguiendo las instrucciones documentadas del Responsable y para
la finalidad indicada. No los usará para fines propios ni los comunicará a terceros.

**3. Confidencialidad.** El Encargado y cualquier persona autorizada por él guardarán secreto sobre los datos, también después
de terminar este contrato.

**4. Seguridad.** El Encargado aplicará las medidas del art. 32 RGPD descritas en el registro de actividades (cifrado, control de
accesos, copias de seguridad, actualizaciones de seguridad, mínimo acceso necesario).

**5. Subencargados.** El Responsable autoriza a Hetzner Online GmbH como proveedor de infraestructura en la UE. El
Encargado informará antes de añadir o cambiar otros subencargados, para que el Responsable pueda oponerse.

**6. Derechos de los interesados.** El Encargado ayudará al Responsable a atender las solicitudes de acceso, rectificación,
supresión, portabilidad, oposición y limitación.

**7. Brechas.** El Encargado notificará al Responsable cualquier brecha de seguridad sin dilación indebida y, en todo caso, en
menos de 24 horas desde que la conozca, con la información disponible para que el Responsable pueda avisar a la AEPD en 72 h.

**8. Fin del encargo.** Al terminar, el Encargado devolverá los datos al Responsable o los suprimirá (incluidas sus copias), a
elección del Responsable, salvo obligación legal de conservarlos.

**9. Auditoría.** El Encargado pondrá a disposición del Responsable la información necesaria para demostrar el cumplimiento de
este contrato.

En [ciudad], a [fecha].

Firma del Responsable — Firma del Encargado
