# Guimero Gestión Total

[English](#english) · [Español](#español)

## English

Use JDK 21, Node.js 24.14.1, npm 11.11.0 and MySQL.

### First run

1. Create a local MySQL database. Use an account that can create and update tables.
2. Copy [backend/.env.example](../backend/.env.example) to `backend/.env`. Set `DB_URL`, `DB_USERNAME` and `DB_PASSWORD`. Use the JDBC URL of the new database.
3. Generate `JWT_SECRET` with `node -p "require('crypto').randomBytes(32).toString('base64')"` and paste the result into `backend/.env`.
4. Set `MAIL_USERNAME` and `MAIL_PASSWORD` with your Gmail address and app password. Set `CONTACT_NOTIFICATION_TO` to the inbox for contact messages.

To capture mail locally instead, follow the [Docker setup](local-stack.md#english).

### Start the app

1. In `backend/`, run `.\mvnw.cmd spring-boot:run` on Windows or `sh mvnw spring-boot:run` on macOS and Linux.
2. In a second terminal, open `frontend/`, run `npm ci` to install dependencies, then `npm start`.

Open [http://localhost:4200](http://localhost:4200), register and confirm your email. Explore the [REST API](http://localhost:8080/swagger-ui/index.html) in Swagger.

---

## Español

Usa JDK 21, Node.js 24.14.1, npm 11.11.0 y MySQL.

### Configuración inicial

1. Crea una base local en MySQL. Usa una cuenta con permisos para crear y modificar tablas.
2. Copia [backend/.env.example](../backend/.env.example) a `backend/.env`. Completa `DB_URL`, `DB_USERNAME` y `DB_PASSWORD`. Usa la URL JDBC de la base nueva.
3. Genera `JWT_SECRET` con `node -p "require('crypto').randomBytes(32).toString('base64')"` y pega el resultado en `backend/.env`.
4. Configura `MAIL_USERNAME` y `MAIL_PASSWORD` con tu dirección de Gmail y una contraseña de aplicación. Indica en `CONTACT_NOTIFICATION_TO` el correo que recibirá las consultas.

Para capturar los mensajes en un buzón local, sigue la [guía de Docker](local-stack.md#español).

### Arranque

1. En `backend/`, ejecuta `.\mvnw.cmd spring-boot:run` en Windows o `sh mvnw spring-boot:run` en macOS y Linux.
2. En otra terminal, entra en `frontend/`, ejecuta `npm ci` para instalar las dependencias y luego ejecuta `npm start`.

Abre [http://localhost:4200](http://localhost:4200), regístrate y confirma tu correo. Consulta la [API REST](http://localhost:8080/swagger-ui/index.html) en Swagger.
