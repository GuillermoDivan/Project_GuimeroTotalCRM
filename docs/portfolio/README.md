# Demostración / Demonstration

## Español

El [video sin audio de 1 minuto y 44 segundos](demo.webm) muestra la aplicación local real. Se ralentizó la grabación para facilitar su lectura. Todos los nombres, correos y registros son ficticios.

El recorrido incluye contacto y lectura del mensaje; registro, reenvío y confirmación del correo; inicio y cierre de sesión; y alta, consulta, edición, ocultación y eliminación de usuarios, empresas, clientes y tareas. También muestra la asignación de una empresa y un responsable al cliente, el cambio de rol de un usuario, el cambio de estado de cliente y tarea, la búsqueda y el tema oscuro. La edición del cliente recibió una respuesta exitosa; la grabación no comprueba el valor mediante una recarga posterior.

La eliminación permanente del usuario recién creado muestra un **conflicto real**: la aplicación responde 409. El esquema y una prueba existente identifican el token de confirmación asociado como causa de ese tipo de conflicto; en esta grabación no se capturó el error SQL. No se presenta como una eliminación exitosa. Las eliminaciones permanentes mostradas para empresa, cliente y tarea sí obtuvieron respuestas exitosas.

La cuenta administradora se preparó directamente en una base de prueba aislada después del registro y la confirmación; el video lo indica. La automatización extrajo el enlace del buzón SMTP local de prueba y abrió la confirmación, sin mostrar un cliente de correo ni un clic sobre el enlace. Esto no acredita la entrega mediante un proveedor externo.

Algunas capturas: [registro](registro.png), [reenvío](reenviar-confirmacion.png), [correo confirmado](correo-confirmado.png), [contacto enviado](contacto-enviado.png), [detalle del mensaje](detalle-contacto.png), [usuario](crear-usuario.png), [conflicto al eliminar usuario](eliminar-usuario-conflicto.png), [empresa](editar-empresa.png), [cliente](editar-cliente.png), [tarea](editar-tarea.png), [eliminación de tarea](eliminar-tarea.png) y [modo oscuro](modo-oscuro.png). El directorio contiene las demás capturas del recorrido.

## English

The [silent 1 minute 44 second video](demo.webm) shows the real local application. Playback was slowed down for readability. All names, email addresses and records are fictional.

It covers contact submission and message details; registration, confirmation resend and email verification; sign-in and sign-out; and creation, viewing, editing, hiding and deletion of users, companies, clients and tasks. It also shows assigning a company and owner to a client, changing a user's role, updating client and task statuses, searching and switching to dark mode. The client update returned a successful response; the recording does not verify the value after reloading.

The permanent deletion of the newly created user shows an **actual conflict**: the application returns 409. The schema and an existing test identify the associated confirmation token as a cause of this kind of conflict; this recording did not capture the SQL error. It is not presented as a successful deletion. The shown permanent deletions of a company, client and task returned successful responses.

The administrator account was prepared directly in an isolated test database after registration and verification; the video identifies this preparation. Automation extracted the link from a local test SMTP mailbox and opened the confirmation page; the video does not show an email client or a click on the link. This does not prove delivery through an external provider.

Selected screenshots: [registration](registro.png), [confirmation resend](reenviar-confirmacion.png), [verified email](correo-confirmado.png), [sent contact message](contacto-enviado.png), [message details](detalle-contacto.png), [user](crear-usuario.png), [user deletion conflict](eliminar-usuario-conflicto.png), [company](editar-empresa.png), [client](editar-cliente.png), [task](editar-tarea.png), [task deletion](eliminar-tarea.png), and [dark mode](modo-oscuro.png). The directory contains the other screenshots from the walkthrough.
