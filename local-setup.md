# Guimero Gestión Total

[English](#english) · [Español](#español)

## English

Use JDK 21, MySQL, Node.js 24.14.1 and npm 11.11.0.

1. Create a local MySQL database. Use [backend/.env.example](backend/.env.example) as a reference for `backend/.env`. Set `DB_URL` to its JDBC URL and fill in `DB_USERNAME` and `DB_PASSWORD`.
2. Generate `JWT_SECRET` with `node -p "require('crypto').randomBytes(32).toString('base64')"`. Set `MAIL_USERNAME` and `MAIL_PASSWORD` to your Gmail address and app password. Use `CONTACT_NOTIFICATION_TO` for the inbox that receives contact messages.
3. From `backend/`, run `.\mvnw.cmd spring-boot:run` on Windows or `sh mvnw spring-boot:run` on macOS and Linux.
4. From `frontend/` in a second terminal, run `npm ci` and `npm start`. Open [http://localhost:4200](http://localhost:4200), register and confirm your email.

To use a local mailbox instead of Gmail, follow the [Docker setup](docs/local-stack.md).

### Architecture

[Angular](frontend/src/app/) calls the [REST API](http://localhost:8080/swagger-ui/index.html) at `/api` on port 8080. [Spring Boot](backend/src/main/java/com/Guimero/GestionTotal/) checks access by role, stores records in MySQL and sends confirmation emails via SMTP.

---

## Español

Usa JDK 21, MySQL, Node.js 24.14.1 y npm 11.11.0.

1. Crea una base MySQL local. Usa [backend/.env.example](backend/.env.example) como referencia para crear `backend/.env`. Asigna la URL JDBC de la base a `DB_URL` y completa `DB_USERNAME` y `DB_PASSWORD`.
2. Genera `JWT_SECRET` con `node -p "require('crypto').randomBytes(32).toString('base64')"`. Configura `MAIL_USERNAME` y `MAIL_PASSWORD` con tu dirección de Gmail y una contraseña de aplicación. Indica en `CONTACT_NOTIFICATION_TO` el correo que recibirá las consultas.
3. En `backend/`, ejecuta `.\mvnw.cmd spring-boot:run` en Windows o `sh mvnw spring-boot:run` en macOS y Linux.
4. En otra terminal, entra en `frontend/`, ejecuta `npm ci` y luego `npm start`. Abre [http://localhost:4200](http://localhost:4200), regístrate y confirma tu correo.

Para probar el correo con un buzón local, sigue la [guía de Docker](docs/local-stack.md).

### Arquitectura

[Angular](frontend/src/app/) consume la [API REST](http://localhost:8080/swagger-ui/index.html) en `/api` por el puerto 8080. [Spring Boot](backend/src/main/java/com/Guimero/GestionTotal/) controla el acceso por rol, guarda los registros en MySQL y envía las confirmaciones por SMTP.
