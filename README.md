# Guimero Gestion Total

## English

Gestion Total helps a team keep its clients, companies, users, tasks and contact messages together. Team members can assign work, track its progress and search for records; administrators manage user access.

The application uses Angular, a Spring Boot REST API and MySQL.

See the [demonstration and screenshots](docs/portfolio/README.md), recorded locally with fictional data.

### Structure and architecture
- `frontend/`: Angular 21, TypeScript 5.9, RxJS, Bootstrap and Bootstrap Icons; standalone components, signals, typed services, authentication guard and JWT interceptor.
- `backend/`: Java 21, Spring Boot 3.5.6 and Maven Wrapper; Web, JPA, Security, OAuth2 Resource Server, Validation, Actuator, JJWT, MapStruct, Lombok and springdoc.
- Backend packages separate Controllers, Services, Repositories, Entities, DTOs, Mappers, Security and Exceptions.
- Tests use Spring Boot/Security Test and Testcontainers MySQL; frontend uses Vitest and Playwright.

### Features and access
The frontend provides registration, login, email confirmation and a protected dashboard. The API provides CRUD, searches, logical deletion and administrator-only hard deletion.

Public registration and administrator-initiated account creation both create USER accounts requiring confirmation of the assigned email. Roles are ADMIN and USER; account operations are checked by ownership and role. Access tokens last two hours and refresh tokens 48 hours. Updating a user invalidates older tokens.

### Local development
Requirements: Java 21, MySQL, Node.js 24.14.1 and npm 11.11.0. Configure `backend/.env` with DB_URL, DB_USERNAME, DB_PASSWORD, JWT_SECRET, MAIL_USERNAME, MAIL_PASSWORD and CONTACT_NOTIFICATION_TO. FRONTEND_URL defaults to `http://localhost:4200`.
See the bilingual [environment catalog](docs/environment-contracts.md) for consumers, public/private data and test sources. The documentary [backend template](backend/.env.example) uses explicit placeholders; it is not automatically loaded or executable and is not test configuration.
The opt-in [local schema migration path](docs/local-schema-migrations.md) uses Flyway/MySQL with checked history and Hibernate validation; default local development retains `update` with Flyway disabled.
For the isolated API/MySQL/RAM-mail Docker path, see the bilingual [local stack runbook](docs/local-stack.md). Angular stays on the host and keeps the same browser API URL.
Safe correlation headers and opt-in private operational files with seven-day event retention are described in the bilingual [operational events guide](docs/operational-observability.md), including offline purge and the separate legacy-console boundary.

From `backend/`: `mvnw.cmd spring-boot:run` and `mvnw.cmd test` (or `sh ./mvnw` on Linux).
From `frontend/`: `npm ci`, `npm start`, `npm run build` and `npm test -- --watch=false`.
For isolated validation (backend default/H2/process, MySQL IT, frontend coverage/build, nine browser mocks and two real H2 browser cases), see the bilingual [local validation runbook](docs/local-validation.md). Preparation is explicit; the runner never installs global tools or reuses unrelated servers.
For read-only worktree/index and locally reachable history auditing, see the bilingual [local secret audit](docs/local-secret-audit.md): pinned portable Gitleaks, projected reports and explicit incomplete coverage, without automatic remediation.
The audit coordinator uses a serial engine with shared operation budgets, bounded reads, exact-result reuse and schema-2 receipts; synthetic integration tests are documented in that guide.
The bilingual [manual validation CI guide](docs/validation-ci.md) describes the shared commands, static lint profile, platform gates and metadata-only artifacts.
Frontend: `http://localhost:4200`; API: `http://localhost:8080/api`; Swagger: `/swagger-ui/index.html`; OpenAPI: `/v3/api-docs`.

---

## Español

Gestión Total ayuda a un equipo a reunir clientes, empresas, usuarios, tareas y mensajes de contacto en un mismo lugar. Permite asignar trabajo, seguir su estado y buscar registros; las personas administradoras gestionan los accesos.

La aplicación utiliza Angular, una API REST con Spring Boot y MySQL.

Consultá la [demostración y las capturas](docs/portfolio/README.md), grabadas localmente con datos ficticios.

## Estructura

- `frontend/`: aplicación Angular 21, TypeScript 5.9, Vitest y Playwright.
- `backend/`: API Spring Boot 3.5.6 sobre Java 21; JPA/MySQL, Security, MapStruct y OpenAPI.

## Requisitos

- Node 24.14.1 y npm 11.11.0.
- Java 21.
- MySQL accesible para el backend.

## Configuración

Crear `backend/.env` localmente. No incluir secretos en Git.

Consultar el [catálogo bilingüe de entorno](docs/environment-contracts.md) para consumidores, datos públicos/privados y fuentes test. La [plantilla backend](backend/.env.example) usa placeholders explícitos: es documental, no se carga ni ejecuta automáticamente y no es configuración test. Sustituir los placeholders con valores locales propios, sin copiar secretos al browser.

`FRONTEND_URL` es opcional y por defecto vale `http://localhost:4200`.
El [recorrido opt-in de migraciones locales](docs/local-schema-migrations.md) usa Flyway/MySQL, historia verificada y Hibernate validate; el desarrollo local por defecto conserva `update` con Flyway deshabilitado.

## Ejecución

Frontend, desde `frontend/`:

```bash
npm ci
npm start
```

Backend, desde `backend/`:

```bash
sh ./mvnw spring-boot:run
```

En Windows usar `mvnw.cmd spring-boot:run`.
El [runbook bilingüe del stack local Docker](docs/local-stack.md) documenta API/MySQL/correo capturable propios, arranque/diagnóstico/down/reset por UUID y frontend en host con la misma URL API.
La [guía bilingüe de eventos operativos privados](docs/operational-observability.md) describe correlación segura, archivos locales con retención de siete días por evento, purga offline y el límite separado de consola legacy.

URLs locales:

- Frontend: `http://localhost:4200`.
- API: `http://localhost:8080/api`.
- Swagger UI: `http://localhost:8080/swagger-ui/index.html`.

## Comandos

| Tarea | Frontend | Backend |
| --- | --- | --- |
| Build | `npm run build` | `sh ./mvnw package` (Windows: `mvnw.cmd package`) |
| Tests | `npm test -- --watch=false` | `sh ./mvnw test` (Windows: `mvnw.cmd test`) |
| Formato | `npx prettier --write .` | No hay comando configurado |

## Funcionalidad actual

La [guía bilingüe de validación local](docs/local-validation.md) documenta preparación explícita y comandos por capa: default/H2/proceso, MySQL IT, cobertura/build frontend, 9 mocks y 2 browser reales H2. El runner conserva gates81%, informes privados y cleanup de recursos propios, sin instalar herramientas globales ni reutilizar servidores ajenos.
La [auditoría local de secretos](docs/local-secret-audit.md) documenta lectura de worktree/índice e historia local alcanzable con Gitleaks portable fijado, reports proyectados y cobertura incompleta explícita, sin remediación automática.
Su coordinador usa engine serial con presupuestos de operación compartidos, lecturas acotadas, reutilización exacta de resultados y recibos schema2; la guía incluye tests de integración sintéticos.
La [guía bilingüe de CI manual de validación](docs/validation-ci.md) describe comandos compartidos, perfil de lint estático, gates por plataforma y artefactos sólo de metadatos.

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

El registro público y el alta iniciada por una persona con rol `ADMIN` crean cuentas `USER` pendientes de confirmación por email. Los POST de autenticación enumerados, `POST /api/contact-message` y la documentación Swagger/OpenAPI son públicos. Las métricas requieren el rol `ADMIN`; para las demás rutas se permiten solicitudes OPTIONS y se requiere un Bearer token en los otros casos. Swagger y OpenAPI están disponibles en `/swagger-ui/index.html` y `/v3/api-docs`.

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
