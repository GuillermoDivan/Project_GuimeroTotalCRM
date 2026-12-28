# Guimero Gestión Total

[English](#english) · [Español](#español)

## English

### Architecture

```mermaid
flowchart TB
    web["Angular"] <-->|REST · /api| api["Java · Spring Boot"]
    api <-->|Clients, companies and tasks| db[(MySQL)]
    api -->|Verification and contact emails| smtp["Spring Mail"]
    smtp -->|SMTP| gmail["Gmail"]
    smtp -.->|Docker alternative| capture["Local SMTP inbox"]
```

### Angular

```text
frontend/src/app/
├── pages/         Sign-in, landing page and CRM dashboard
├── services/      API clients for accounts, clients, companies and tasks
├── guards/        Session and administrator checks
├── interceptors/  Authentication and request limits
├── shared/        Tables, dialogs and notifications
└── app.routes.ts  Routes
```

### Java

```text
backend/src/main/java/com/Guimero/GestionTotal/
├── Controllers/   REST endpoints
├── Services/      Client management, task assignment and email
├── Security/      JWT validation and rate limits
├── Entities/      CRM entities
├── Repositories/  Database access with Spring Data JPA
└── Dtos/          Request and response models
```

### Other technologies

- **Frontend** — TypeScript, RxJS and Bootstrap.
- **Backend** — Spring Security, JWT, Hibernate and OpenAPI.
- **Build and deployment** — Node.js, npm, Maven and Docker Compose.
- **Testing** — JUnit, Testcontainers, Vitest and Playwright.

## Español

### Arquitectura

```mermaid
flowchart TB
    web["Angular"] <-->|REST · /api| api["Java · Spring Boot"]
    api <-->|Clientes, empresas y tareas| db[(MySQL)]
    api -->|Verificación y consultas| smtp["Spring Mail"]
    smtp -->|SMTP| gmail["Gmail"]
    smtp -.->|Alternativa con Docker| capture["Buzón SMTP local"]
```

### Angular

```text
frontend/src/app/
├── pages/         Acceso, portada y panel del CRM
├── services/      Clientes de API para cuentas, clientes, empresas y tareas
├── guards/        Control de sesión y de acceso administrativo
├── interceptors/  Autenticación y límites de solicitudes
├── shared/        Tablas, diálogos y avisos
└── app.routes.ts  Rutas
```

### Java

```text
backend/src/main/java/com/Guimero/GestionTotal/
├── Controllers/   Puntos de acceso de la API REST
├── Services/      Gestión de clientes, asignación de tareas y correo
├── Security/      Validación de JWT y límites de solicitudes
├── Entities/      Entidades del CRM
├── Repositories/  Acceso a datos con Spring Data JPA
└── Dtos/          Modelos de solicitudes y respuestas
```

### Otras tecnologías

- **Frontend** — TypeScript, RxJS y Bootstrap.
- **Backend** — Spring Security, JWT, Hibernate y OpenAPI.
- **Compilación y despliegue** — Node.js, npm, Maven y Docker Compose.
- **Pruebas** — JUnit, Testcontainers, Vitest y Playwright.
