# Guimero Gestion Total

Aplicación CRM compuesta por un frontend Angular y una API REST Spring Boot con persistencia MySQL.

## Estructura

- `GuimeroGestionTotalFrontend/`: aplicación Angular 21.
- `GuimeroGestionTotalBackend/`: API Spring Boot 3.5.6 sobre Java 21.
- `AGENTS.md`: reglas locales para agentes; no se commitea.

## Requisitos

- Node/npm compatible con `npm@11.2.0`.
- Java 21.
- MySQL accesible para el backend.

## Configuración

Crear `GuimeroGestionTotalBackend/.env` localmente. No incluir secretos en Git.

```dotenv
DB_URL=jdbc:mysql://localhost:3306/gestion_total
DB_USERNAME=...
DB_PASSWORD=...
JWT_SECRET=...
FRONTEND_URL=http://localhost:4200
MAIL_USERNAME=...
MAIL_PASSWORD=...
CONTACT_NOTIFICATION_TO=...
```

`FRONTEND_URL` es opcional y por defecto vale `http://localhost:4200`.

## Ejecución

Frontend, desde `GuimeroGestionTotalFrontend/`:

```bash
npm install
npm start
```

Backend, desde `GuimeroGestionTotalBackend/`:

```bash
./mvnw spring-boot:run
```

En Windows usar `mvnw.cmd spring-boot:run`.

URLs locales:

- Frontend: `http://localhost:4200`.
- API: `http://localhost:8080/api`.
- Swagger UI: `http://localhost:8080/swagger-ui/index.html`.

## Comandos

| Tarea | Frontend | Backend |
| Build | `npm run build` | `./mvnw package` |
| Tests | `npm test` | `./mvnw test` |
| Formato | `npx prettier --write .` | No hay comando configurado |

## Funcionalidad actual

El frontend expone login, registro y un dashboard protegido con vistas de clientes, usuarios, empresas y tareas. El backend ofrece autenticación JWT y CRUD para esos cuatro recursos, además de búsquedas.

Rutas frontend principales:

- `/iniciar-sesion`
- `/registrarse`
- `/verificar-email?token=...`
- `/dashboard/clientes`
- `/dashboard/usuarios`
- `/dashboard/empresas`
- `/dashboard/tareas`

Endpoints de autenticación:

- `POST /api/auth/register`
- `POST /api/auth/login`
- `POST /api/auth/refresh`
- `POST /api/auth/logout`
- `POST /api/auth/verify-email`
- `POST /api/auth/resend-verification`

El registro público y el alta iniciada por una persona con rol `ADMIN` crean cuentas `USER` pendientes de confirmación por email. Los demás endpoints requieren un Bearer token, salvo el contacto público y los endpoints de confirmación. Swagger y OpenAPI están disponibles en `/swagger-ui/index.html` y `/v3/api-docs`.

La confirmación vence a las 24 horas. El reenvío se puede solicitar desde el inicio de sesión y respeta un cooldown de 60 segundos. Una confirmación repetida es idempotente.

## Detalles de desarrollo

- El frontend usa Bootstrap, Bootstrap Icons, componentes standalone, signals, un guard de autenticación y un interceptor que agrega el JWT y renueva tokens ante `401`.
- Los servicios frontend apuntan actualmente a `http://localhost:8080/api` mediante `environment.development.ts`.
- El backend organiza el código en Controllers, Services, Repositories, Entities, DTOs, Mappers y Security.
- Los roles disponibles son `ADMIN` y `USER`.
- Las respuestas de error REST usan `status`, `code`, `message` y `errors`; los status principales son `400`, `401`, `403`, `404` y `409` según el caso.
- El registro público y el alta de cuentas por `ADMIN` crean usuarios `USER` y envían confirmación al email asignado. El rol no forma parte del DTO de alta; los usuarios autenticados pueden consultar usuarios habilitados y confirmados para asignación y los administradores pueden consultar también registros ocultos o pendientes, modificar roles/estados y ejecutar hard deletes según las reglas vigentes.
- Un `USER` puede trabajar con clientes, empresas y tareas, y consultar o modificar únicamente su propia cuenta.
- Los usuarios normales reciben solo registros habilitados y confirmados; los administradores pueden ver también registros ocultos, pendientes de confirmación y su estado.
- Los tokens duran dos horas para access y 48 horas para refresh. Modificar un usuario invalida sus tokens anteriores.
