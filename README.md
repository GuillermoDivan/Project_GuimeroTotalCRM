# Guimero Gestión Total

[English](#english) · [Español](#español)

## English

**Track client follow-ups with assigned tasks, owners and due dates.**

[Watch the demo](https://youtu.be/GMxczj9L1Mg) · [Local setup](docs/local-verification.md#english) · [Architecture](docs/architecture.md#english)

### Walkthrough

1. **Read an inquiry** in the contact inbox.
2. **Add the client**, link them to a company and assign a team member.
3. **Schedule a follow-up** with a due date. Mark the task complete once you’ve contacted the client.

Administrators assign team members’ roles from the user panel.

### Technologies

| Area | Tools |
| --- | --- |
| [Frontend](frontend/) | Angular 21 · TypeScript · RxJS · Bootstrap |
| [Backend](backend/) | Java 21 · Spring Boot 3.5.6 · JPA · MySQL |
| Access | Spring Security · JWT |
| Email | Spring Mail · SMTP |
| Tests | JUnit · Testcontainers · Vitest · Playwright |

### Screenshots

![Task list with the client, company, status and due date.](docs/portfolio/tareas.png)

<details>
<summary>View more screenshots</summary>

![Contact message and sender details.](docs/portfolio/detalle-contacto.png)

![Assigning a company and a team member to a client.](docs/portfolio/asignaciones-cliente.png)

![Follow-up task details.](docs/portfolio/detalle-tarea.png)

![A completed task in the list.](docs/portfolio/tarea-completada.png)

![User management panel.](docs/portfolio/usuarios.png)

![Companies in dark mode.](docs/portfolio/modo-oscuro.png)

[All screenshots](docs/portfolio/)

</details>

### Authorship and terms

[Copyright 2026 GuillermoDivan](LICENSE) applies **only to the author's own contributions**.

---

## Español

**Organiza el seguimiento de cada cliente con tareas, responsables y fechas límite.**

[Ver la demo](https://youtu.be/zOfDmvSDkz4) · [Instalación local](docs/local-verification.md#español) · [Arquitectura](docs/architecture.md#español)

### Recorrido

1. **Lee una consulta** en la bandeja de mensajes de contacto.
2. **Registra al cliente** y asígnale una empresa y un responsable.
3. **Programa el seguimiento** con una fecha límite. Cuando hayas contactado al cliente, marca la tarea como completada.

Desde el panel de usuarios, los administradores asignan los roles del equipo.

### Tecnologías

| Área | Herramientas |
| --- | --- |
| [Frontend](frontend/) | Angular 21 · TypeScript · RxJS · Bootstrap |
| [Backend](backend/) | Java 21 · Spring Boot 3.5.6 · JPA · MySQL |
| Acceso | Spring Security · JWT |
| Correo | Spring Mail · SMTP |
| Pruebas | JUnit · Testcontainers · Vitest · Playwright |

### Capturas

![Lista de tareas con cliente, empresa, estado y fecha límite.](docs/portfolio/tareas.png)

<details>
<summary>Ver más capturas</summary>

![Consulta y datos de contacto de quien la envió.](docs/portfolio/detalle-contacto.png)

![Selección de la empresa y el responsable de un cliente.](docs/portfolio/asignaciones-cliente.png)

![Detalle de una tarea de seguimiento.](docs/portfolio/detalle-tarea.png)

![Tarea completada en el listado.](docs/portfolio/tarea-completada.png)

![Panel de gestión de usuarios.](docs/portfolio/usuarios.png)

![Listado de empresas en modo oscuro.](docs/portfolio/modo-oscuro.png)

[Todas las capturas](docs/portfolio/)

</details>

### Autoría y términos

[Copyright 2026 GuillermoDivan](LICENSE) se aplica **sólo a sus aportaciones propias**.
