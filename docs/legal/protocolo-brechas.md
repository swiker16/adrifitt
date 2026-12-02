# Protocolo de brechas de seguridad (art. 33 y 34 RGPD)

Una brecha es cualquier incidente que destruye, pierde, altera o expone datos personales, o deja acceder a ellos sin
autorización. Ejemplos: alguien entra en el servidor o en la base de datos, se publica por error el bucket de S3, se roba
el portátil o el móvil con sesión abierta, un email con datos sale al destinatario equivocado o se borran datos sin copia.

## En cuanto se detecta (hora 0)

1. **Contener:** cambiar contraseñas y claves afectadas (claves S3 de Hetzner, Brevo, base de datos, `JWT_SECRET`, que cierra todas las sesiones),
   bloquear accesos, cerrar el bucket o apagar lo comprometido.
2. **Avisar** al responsable (Adri) si lo detecta el soporte técnico. Plazo: menos de 24 h según el contrato de encargo.
3. **Anotar** en el registro de abajo qué ha pasado, cuándo empezó, cuándo se detectó, qué datos y cuántas personas.

## Antes de 72 horas desde que se conoce

4. **Valorar el riesgo** para las personas. Con datos de salud, casi siempre hay riesgo. La herramienta
   [Comunica-Brecha RGPD](https://www.aepd.es/guias-y-herramientas/herramientas/comunica-brecha-rgpd) de la AEPD ayuda a decidir.
5. **Notificar a la AEPD** si hay riesgo, en su sede electrónica: <https://sedeagpd.gob.es> → «Notificación de brechas de
   seguridad». Si aún falta información, se notifica igualmente en plazo y se completa después.

## Si el riesgo es alto

6. **Avisar a los afectados** sin dilación, con un lenguaje claro: qué ha pasado, qué datos, qué hemos hecho, qué pueden hacer
   (p. ej. cambiar su contraseña) y un contacto. Se puede usar el email de la app desde la sección «Emails».

## Después

7. Corregir la causa, revisar las medidas de seguridad y actualizar este documento si hace falta.

---

## Registro de incidentes

Hay que documentar **todas** las brechas, también las que no se notifican (art. 33.5).

| Fecha detección | Qué pasó | Datos y nº de personas | Riesgo | ¿Notificada a la AEPD? (fecha) | ¿Avisados los afectados? | Medidas tomadas |
|---|---|---|---|---|---|---|
| | | | | | | |
