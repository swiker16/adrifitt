# Registro de actividades de tratamiento (art. 30 RGPD)

> Plantilla rellenada con lo que hace la aplicación. Completa los campos entre corchetes, revísala si cambia el servicio y
> guárdala: la AEPD puede pedirla. Es obligatoria porque se tratan datos de salud (art. 30.5 RGPD).

**Responsable:** [Nombre y apellidos de Adri] · NIF [ ] · [Domicilio] · [Email] · [Teléfono]
**Delegado de protección de datos:** no designado (no obligatorio: no es tratamiento a gran escala, art. 37 RGPD y art. 34 LOPDGDD).
**Fecha de la última revisión:** [dd/mm/aaaa]

---

## 1. Solicitudes de nuevos clientes

| | |
|---|---|
| **Finalidad** | Responder a la solicitud de «Quiero empezar» y valorar, con el cuestionario inicial, si se puede aceptar a la persona |
| **Base legal** | Medidas precontractuales a petición del interesado (art. 6.1.b). Datos de salud: consentimiento explícito (art. 9.2.a) |
| **Interesados** | Personas que solicitan el servicio |
| **Categorías de datos** | Identificativos y contacto; objetivo, sexo, fecha de nacimiento, altura, peso, hábitos; **salud**: lesiones, enfermedades, alergias, medicación, tensión, ciclo menstrual, medidas y fotos corporales |
| **Destinatarios** | Ninguno. Encargados: alojamiento, email (ver [encargados](encargados-del-tratamiento.md)) |
| **Transferencias internacionales** | No, salvo que el proveedor de email (Brevo) use subencargados fuera de la UE para los emails de aviso: con cláusulas contractuales tipo (art. 46) |
| **Plazo de supresión** | 12 meses desde la última actividad si no llega a ser cliente (automático); si es aceptado, pasa a la actividad 2 |
| **Medidas de seguridad** | Ver apartado «Medidas técnicas y organizativas» |

## 2. Prestación del servicio de entrenamiento y nutrición

| | |
|---|---|
| **Finalidad** | Preparar y ajustar planes de entrenamiento y alimentación, revisar seguimientos, chat, recordatorios, gestión de la app |
| **Base legal** | Ejecución del contrato (art. 6.1.b). Datos de salud: consentimiento explícito (art. 9.2.a), registrado en la app con fecha y versión |
| **Interesados** | Clientes |
| **Categorías de datos** | Identificativos y contacto; usuario; **salud**: cuestionario, medidas, peso, fotos de progreso, analíticas, sensaciones, vídeos de técnica; registros de entreno, comidas, suplementos; mensajes |
| **Destinatarios** | Ninguno. Encargados: alojamiento, email, soporte técnico, servicios push (solo aviso cifrado) |
| **Transferencias internacionales** | Solo el aviso push cifrado si el cliente activa notificaciones (Google/Apple/Mozilla: Marco de Privacidad de Datos UE-EE. UU. / cláusulas tipo) y, para los emails, los subencargados de Brevo fuera de la UE si los usa (cláusulas tipo) |
| **Plazo de supresión** | Mientras dure la relación; hasta 12 meses tras la baja (la app crea una tarea para borrarlo) o antes si lo pide |

## 3. Cobros y facturación

| | |
|---|---|
| **Finalidad** | Gestionar suscripciones, cobros y facturas |
| **Base legal** | Ejecución del contrato (art. 6.1.b) y obligación legal (art. 6.1.c: Código de Comercio, Ley General Tributaria) |
| **Interesados** | Clientes |
| **Categorías de datos** | Identificativos, plan, importes, fechas, método y referencia de pago (sin datos de tarjeta) |
| **Destinatarios** | Agencia Tributaria y gestoría [nombre de la gestoría, si la hay: es encargado del tratamiento] |
| **Plazo de supresión** | En la app, hasta que se borra el cliente. Facturas en la contabilidad: 6 años (art. 30 Código de Comercio) / 4 años (LGT) |

## 4. Reseñas en la web

| | |
|---|---|
| **Finalidad** | Publicar en la web la opinión del cliente con su nombre e inicial |
| **Base legal** | Consentimiento (art. 6.1.a), retirable desde la app |
| **Categorías de datos** | Nombre e inicial del apellido, valoración, texto, plan |
| **Plazo de supresión** | Hasta que el cliente la retira o se borra el cliente |

## 5. Seguridad de la aplicación

| | |
|---|---|
| **Finalidad** | Proteger cuentas y servicio: límites de intentos, registros técnicos, reportes de errores |
| **Base legal** | Interés legítimo (art. 6.1.f) |
| **Categorías de datos** | IP, usuario, navegador, fecha y hora, descripción del error |
| **Plazo de supresión** | Registros (logs): rotación automática de Docker (5 × 10 MB por servicio, unos días o semanas), siempre menos de 90 días. El servidor web no guarda registro de accesos |

---

## Medidas técnicas y organizativas (art. 32)

- Conexión cifrada (HTTPS, certificado de Let's Encrypt renovado automáticamente).
- Servidor, base de datos y archivos en la Unión Europea (Hetzner, Alemania); emails con Brevo (Francia).
- Servidor con acceso SSH solo por clave, sin acceso de root, cortafuegos (solo HTTPS y SSH), fail2ban y
  actualizaciones de seguridad automáticas. La base de datos no es accesible desde internet.
- Contraseñas con bcrypt; tokens de activación y recuperación guardados como hash, de un solo uso y con caducidad.
- Sesiones JWT que caducan (24 h) y se invalidan al cambiar la contraseña; passkeys opcionales.
- Límite de intentos de acceso por usuario e IP; protección anti-spam en el formulario público.
- Fotos, analíticas y vídeos en almacenamiento privado; solo se sirven con la sesión del cliente o del entrenador.
- Separación del espacio de pruebas (datos de prueba que el entrenador real no ve).
- Content-Security-Policy restrictiva, sin scripts ni recursos de terceros.
- Copias de seguridad automáticas cada noche: base de datos cifrada (AES-256) y archivos, en un bucket privado,
  durante 30 días (un cliente borrado desaparece de las copias en ese plazo).
- Acceso de administración solo para el responsable y el encargado de soporte, con contrato y deber de confidencialidad.
- Procedimiento de brechas documentado ([protocolo](protocolo-brechas.md)).

## ¿Hace falta una evaluación de impacto (EIPD, art. 35)?

Se tratan datos de salud, pero de pocas personas (decenas de clientes de un entrenador individual), sin perfiles automatizados,
sin vigilancia sistemática y sin combinación de fuentes. Con la lista de la AEPD (art. 35.4) se cumple un solo criterio (categorías
especiales), por lo que **en principio no es obligatoria**. Revísalo si el servicio crece mucho (cientos de clientes o varios
entrenadores) o si se añade algo como asistencia con IA sobre los datos de salud: entonces sí conviene hacerla.
