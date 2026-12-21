# Clientes que ya tiene Adri: alta e importación

Los clientes actuales de Adri ya le dieron sus datos (WhatsApp, hojas de cálculo, PDF…), pero no con la información de la
política de privacidad de la app ni con un consentimiento registrado. Pasarlos a AdriFitt es un tratamiento nuevo, con
nuevos encargados (el proveedor de servidores, Hetzner o AWS), así que hay que informarles y conseguir su consentimiento explícito para los datos de salud.

## Cómo hacerlo con la app

1. **Aviso previo** (recomendado): antes de crear las cuentas, Adri manda un mensaje a cada cliente contándole que pasa a usar
   AdriFitt, con el enlace a `/privacidad`. Ejemplo:

   > Hola [nombre], a partir de ahora voy a llevar tu plan desde mi app, AdriFitt: tendrás tu rutina, tu dieta y los
   > seguimientos en el móvil. Te llegará un email para activar tu cuenta. Aquí puedes ver cómo trato tus datos:
   > [enlace a /privacidad]. Si prefieres que no pase tus datos a la app, dímelo y seguimos como hasta ahora.

2. **Alta del cliente** desde la lista de clientes, solo con los datos que pide el formulario. **No copies datos de salud antiguos**
   (lesiones, analíticas, fotos) a las notas antes de que el cliente acepte en la app.
3. Al entrar por primera vez, el cliente **tiene que aceptar la política de privacidad y dar su consentimiento explícito para
   los datos de salud** (pantalla `/aceptar-privacidad`). Queda registrado con fecha y versión. Si no acepta, la app no le deja
   continuar (solo puede cerrar sesión).
4. El cuestionario inicial (obligatorio al crear el cliente) recoge sus datos de salud con su propio consentimiento expreso.
   A partir de ahí ya se pueden añadir notas, fotos o analíticas.
5. Si un cliente no quiere estar en la app, no se crea su cuenta (o se borra desde su ficha si ya se creó).

## Importación masiva

Si se hace una importación masiva (pendiente de desarrollar), debe seguir las mismas reglas: crear la cuenta solo con datos
identificativos y de contacto, enviar el email de activación y dejar que el cliente acepte la política y rellene el
cuestionario. Nada de datos de salud importados sin consentimiento registrado en la app.

## Menores

La app solo acepta clientes de 18 años o más. Si Adri entrena a algún menor, no debe darlo de alta en la app sin consultarlo
antes con un abogado (consentimiento de los padres, art. 7 LOPDGDD).
