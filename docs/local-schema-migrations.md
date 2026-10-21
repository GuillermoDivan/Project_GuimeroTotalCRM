# Local MySQL schema migrations / Migraciones de esquema MySQL local

## English

### Two separate local paths

- Default development keeps Hibernate `ddl-auto=update` and Flyway disabled. Existing local databases are not automatically adopted by the migration path.
- The opt-in `local-migrated` profile uses Flyway OSS **11.7.2**, managed by Spring Boot **3.5.6**, plus the MySQL module and the existing Connector/J **9.4.0** driver. It requires Java **21** and MySQL **8.0.36** with `lower_case_table_names=0`.
- Use a **separate, owned, initially empty schema** with `utf8mb4` / `utf8mb4_0900_ai_ci`. The selected migration account must have ALL privileges on that schema (or administrative ALL privileges), so the inventory includes tables, views, triggers, routines and events. The application never creates a database or grants privileges.
- Configure the existing DB_URL, DB_USERNAME and DB_PASSWORD variables for that schema. Do not point the migration profile at the development `update` schema. Only a loopback MySQL URL is accepted; no second Flyway datasource, external profile or target-version override is supported.

From `backend/`, after selecting JDK21 for that process:

```powershell
.\mvnw.cmd spring-boot:run "-Dspring-boot.run.profiles=local-migrated"
```

V1 creates the six current CRM tables, including contact messages and email verification tokens, preserving UUID binary IDs, column naming, enum representations, nullability, defaults and uniqueness. V2 installs their five existing foreign keys without cascade. **V1 alone is not an operational application version.** Startup reaches V2, verifies the physical contract and history, and runs Hibernate `validate` before the web server becomes available. Registration, role/ownership rules and non-persistent refresh tokens are unchanged.

### Validation and recovery

The profile checks actual table/column types, charset/collation, null/default, primary/unique keys, ordered indexes, CHECK enforcement and foreign-key rules. It also examines history entries, column names/order and checksums (not every physical option of the history table). The resolved SQL manifest must contain only V1/V2 even on an empty schema. Bound native JPA options and the final Hibernate factory map must retain `validate`; bracket/legacy schema-generation overrides fail before initialization. Unknown nonempty schemas, baseline markers, failed/missing/future versions and physical drift fail closed; startup never runs `update`, `repair`, `baseline` or `clean` to mask them. A schema-level advisory lock covers precheck, migration and postcheck for cooperating starts.

MySQL DDL is **not transactionally rolled back across a migration**. A failed V2 can leave earlier foreign keys and their support indexes installed. Before recovery, capture the actual partial objects, history and data. Correct the cause, remove only proven new partial objects, restore the exact V1 contract, and only then perform an explicit Flyway repair using unchanged scripts and locations. Verify that repair removed only the failed entry, then reapply V2 and verify data/history/constraints. `repair` is not an undo command and must not legitimize a modified successful checksum. Recreating a disposable schema is an alternative, not proof of data-preserving recovery.

For future incompatible changes, use expand/contract or a new forward migration. Roll back the application only when its compatibility with the current schema has been demonstrated; do not edit successful migrations. Flyway OSS source is Apache2.0; preserve applicable licenses/notices when distributing. This path does not require Teams/Enterprise undo features.

### Focal validation command

From the repository root on local Windows with the installed JDK21, Docker Desktop and cached MySQL8.0.36 image:

```powershell
node "scripts/schema-migrations.mjs"
```

The fixed selector runs `SchemaMigrationIT` in a directly owned Java21 process on an isolated backend source copy. Maven prepares dependencies/bytecode without running a DB test fork. Each invocation creates private reports under `reports/schema-migrations/<run>/`: rediscovered source/JAR hashes, raw compile/runtime logs, exact JUnit XML cases, metadata/data/history snapshots, durable early resource inventory and closure/cleanup receipts. No dotenv or DB/mail/JVM overrides are inherited. Docker API1.44 is selected only in the test JVM, not the host configuration. MySQL readiness uses logs, not JDBC; identity/labels/image/port/schema are bound before the first connection. The effective container startup policy is one attempt after Testcontainers configuration.

Fixed control probes, from the same root:

```powershell
node "scripts/schema-migrations.mjs" readiness
node "scripts/schema-migrations.mjs" migrate
node "scripts/schema-migrations.mjs" context
node "scripts/schema-migrations.mjs" timeout-readiness
node "scripts/schema-migrations.mjs" early-fail
node "scripts/schema-migrations.mjs" inventory-fail
```

These use new disposable resources and intentionally cancel/fail at the named lifecycle stage; they are closure probes, not JUnit suite passes. Migrate cancellation uses an in-flight own-DB JDBC query, without editing installed migration bytes. Ctrl+C sends a run-bound cooperative request. The JVM interrupts only its worker, aborts/closes its connections, closes its contexts and then stops its own databases. Quiescence, direct-process exit, recorded Windows console-host exit and exact resource absence are checked separately. Missing inventory or closure acknowledgement remains FAIL/INCOMPLETE; forced termination of the directly spawned JVM handle is not cleanup proof and never triggers an unrelated PID/tree kill.

The tests cover empty/repeated startup, related V1 data upgraded to V2, checksum/history/physical drift rejection, partial failure/restart/explicit recovery, current constraints and H2 coexistence with Flyway disabled. Intentional failures remain visible in private logs. These tests are separate from the rate-limit MySQL selector, frontend/browser validation and coverage gates; do not export raw reports as public documentation.
The inventory-fail probe intentionally invalidates an early inventory and must exit non-zero with a durable INCOMPLETE receipt; it must not claim successful cleanup from a partial list.
The default selection preserves the original 13 methods and adds two Hikari/MySQL methods (15 exact JUnit cases). They persist/flush/clear/find the existing Date, Instant, LocalDateTime, UUID, ordinal and nullable mappings, and verify pool/context closure in normal and induced startup failure. Temporal inputs use milliseconds for Date and microseconds for Instant/LocalDateTime; reports record the actual JVM/JDBC/SQL time context without selecting a new timezone policy. The real Hikari pool obtains its physical connections through the same owned-target guard; H2 is not MySQL evidence.
Additional fixed probes are `pool`, `cancel-preparation`, `cancel-suite`, `receipt-fail` and `binding-fail`. Preparation uses a directly observed Java21 Maven process from the wrapper-selected cached distribution (missing cache fails closed; no installation). Cancellation stops that exact preparation handle and never launches the suite afterward. Error/exit/close listeners and control are installed immediately after spawn, before receipt I/O. `cancel-suite` runs the normal suite path and must exit non-zero even when closure succeeds; only explicit expected closure probes may exit zero. Receipt/binding I/O failures must retain durable INCOMPLETE and must not infer cleanup from missing or partial inventory. `pool` cancels with a real Hikari lease and context open. These probes do not certify every signal, parent-loss or arbitrary ACK stall.
For the recursive SQL-resource and bound JPA-destination guards, `node "scripts/schema-migrations.mjs" residual` runs only the two dedicated regression methods and two existing profile/action positives. SQL locations are inventoried recursively by relative path (filesystem classpath and JAR, including archives without directory entries) before `info`, which can dispatch SQL callbacks. Only the two root V1/V2 resources are accepted; nested or duplicate scripts/callbacks fail closed. Bound/final `hibernate.default_catalog` and `hibernate.default_schema` overrides are rejected, including bracket keys and late customizers; no other catalog is adopted to validate them.

## Español

### Dos recorridos locales separados

- El desarrollo por defecto conserva Hibernate `ddl-auto=update` y Flyway deshabilitado. No se adoptan automáticamente las bases locales existentes.
- El perfil opt-in `local-migrated` usa Flyway OSS **11.7.2**, gestionado por Spring Boot **3.5.6**, su módulo MySQL y el driver Connector/J **9.4.0** existente. Requiere Java **21**, MySQL **8.0.36** y `lower_case_table_names=0`.
- Usar un **schema propio, separado e inicialmente vacío**, con `utf8mb4` / `utf8mb4_0900_ai_ci`. La cuenta migradora debe tener ALL sobre ese schema (o ALL administrativo), para inventariar también views, triggers, rutinas y eventos. La aplicación no crea bases ni concede permisos.
- Configurar las variables existentes DB_URL, DB_USERNAME y DB_PASSWORD para ese destino. No apuntar al schema de desarrollo con `update`. Sólo se admite MySQL loopback; no hay segundo datasource Flyway, perfil externo ni override de target.

Desde `backend/`, seleccionando JDK21 sólo para el proceso:

```powershell
.\mvnw.cmd spring-boot:run "-Dspring-boot.run.profiles=local-migrated"
```

V1 crea las seis tablas actuales, incluidos contacto y tokens de confirmación de email, preservando UUID binarios, nombres, enums, nulos, defaults y unicidad. V2 instala las cinco FK existentes sin cascade. **V1 sola no es una versión operativa.** El arranque alcanza V2, contrasta esquema/historia y ejecuta Hibernate `validate` antes de disponibilizar el servidor web. Altas, permisos/ownership y refresh no persistente permanecen iguales.

### Validación y recuperación

El perfil comprueba tipos reales, charset/collation, nulos/defaults, PK/UNIQUE, índices ordenados, CHECK enforced y reglas FK, además de entradas, nombres/orden de columnas y checksums de historia (no todas sus opciones físicas). El manifest SQL resuelto admite sólo V1/V2 incluso con schema vacío. El mapa JPA enlazado y el mapa final de la factory Hibernate deben conservar `validate`; overrides bracket/legacy de schema-generation fallan antes de inicializar. Un schema desconocido no vacío, baseline marker, versiones fallidas/faltantes/futuras o drift físico detienen el arranque. No se usa `update`, `repair`, `baseline` ni `clean` automático para ocultarlos. Un lock consultivo por schema cubre precheck/migración/postcheck de arranques cooperantes.

MySQL **no revierte transaccionalmente todo el DDL de una migración**. V2 fallida puede conservar FK anteriores e índices soporte. Antes de recuperar, capturar objetos parciales, historia y datos. Corregir la causa, retirar sólo objetos nuevos demostrados, restablecer el contrato V1 exacto y recién entonces ejecutar repair explícito con scripts/locations intactos. Contrastar que sólo se retiró la entrada fallida; reaplicar V2 y verificar datos/historia/constraints. `repair` no es undo ni permite legitimar un checksum exitoso modificado. Recrear un schema descartable es una alternativa, no evidencia de recuperación preservando datos.

Los cambios incompatibles futuros usan expand/contract o una nueva migración forward. Revertir aplicación sólo con compatibilidad de esquema demostrada; no editar scripts exitosos. Flyway OSS es Apache2.0: conservar licencias/avisos aplicables al distribuir. No se requieren funciones undo comerciales.

### Comando focal

Desde la raíz, en Windows local con JDK21 instalado, Docker Desktop e imagen MySQL8.0.36 cacheada:

```powershell
node "scripts/schema-migrations.mjs"
```

El selector fijo ejecuta `SchemaMigrationIT` en un proceso Java21 propio directo sobre copia backend aislada. Maven prepara dependencias/bytecode sin fork de tests DB. Cada run conserva en `reports/schema-migrations/<run>/` hashes de fuente/JAR redescubiertos, logs compile/runtime raw, casos JUnit XML exactos, snapshots metadata/datos/historia, inventario durable temprano y recibos de cierre/retirada. No hereda dotenv ni overrides DB/mail/JVM. API Docker1.44 sólo en JVM test; sin configuración del host. Readiness MySQL por logs sin JDBC; identidad/labels/imagen/puerto/schema ligados antes de conectar. La política efectiva del contenedor es un intento tras configure de Testcontainers.

Sondas de control fijas desde la misma raíz:

```powershell
node "scripts/schema-migrations.mjs" readiness
node "scripts/schema-migrations.mjs" migrate
node "scripts/schema-migrations.mjs" context
node "scripts/schema-migrations.mjs" timeout-readiness
node "scripts/schema-migrations.mjs" early-fail
node "scripts/schema-migrations.mjs" inventory-fail
```

Usan recursos nuevos descartables e inducen cancelación/fallo en la etapa indicada; son pruebas de cierre, no PASS de suite JUnit. La cancelación migrate usa JDBC propio en vuelo, sin editar bytes instalados. Ctrl+C envía solicitud cooperativa ligada al run. La JVM interrumpe sólo su worker, aborta/cierra conexiones, cierra contextos y luego sus bases propias. Quiescencia, salida del proceso directo, salida del conhost Windows registrado y ausencia exacta de recursos se comprueban por separado. Inventario o ACK faltante permanece FAIL/INCOMPLETE; terminar forzadamente sólo el handle JVM directo no prueba cleanup ni permite matar PID/árbol ajeno.

Se prueba vacío/repetición, datos relacionados V1→V2, rechazo checksum/historia/drift, fallo parcial/reinicio/recuperación explícita, constraints actuales y H2 con Flyway deshabilitado. Los fallos inducidos quedan visibles en logs privados. Este foco no sustituye el selector MySQL rate-limit, frontend/browser ni gates de cobertura. No exportar informes raw como documentación pública.
La sonda inventory-fail invalida deliberadamente un inventario temprano y debe salir no-cero con recibo durable INCOMPLETE; no puede acreditar cleanup exitoso desde una lista parcial.
La selección por defecto conserva los 13 métodos originales y añade dos Hikari/MySQL (15 casos JUnit exactos). Ejecutan persist/flush/clear/find de Date, Instant, LocalDateTime, UUID, ordinal y nulos del modelo, y verifican cierre de pool/contexto normal y ante fallo de arranque inducido. Las entradas usan milisegundos para Date y microsegundos para Instant/LocalDateTime; se captura el contexto JVM/JDBC/SQL realmente observado sin elegir política TZ nueva. El pool Hikari real obtiene conexiones físicas por la misma guarda del destino propio; H2 no acredita MySQL.
Sondas fijas adicionales: `pool`, `cancel-preparation`, `cancel-suite`, `receipt-fail` y `binding-fail`. La preparación usa JVM Java21 Maven directa observada, de la distribución cacheada seleccionada por el wrapper (cache ausente falla; no instala). Cancelar detiene ese handle exacto y nunca lanza la suite después. Listeners error/exit/close y control se instalan inmediatamente tras spawn, antes del I/O del recibo. `cancel-suite` usa el camino de suite normal y debe salir no-cero aunque cierre correctamente; sólo sondas explícitas esperadas pueden devolver cero. Fallos I/O de receipt/binding conservan INCOMPLETE durable sin inferir cleanup desde inventario faltante/parcial. `pool` cancela con lease Hikari y contexto reales abiertos. No certifican todas las señales, pérdida de parent ni stalls ACK arbitrarios.
Para las guardas de recursos SQL recursivos y destino JPA enlazado, `node "scripts/schema-migrations.mjs" residual` ejecuta sólo los dos métodos nuevos y dos positivos existentes de perfil/acción. La location SQL se inventaría recursivamente por path relativo (classpath filesystem y JAR, incluso sin entradas de directorio) antes de `info`, que puede ejecutar callbacks SQL. Sólo se aceptan V1/V2 de raíz; scripts/callbacks anidados o duplicados fallan. Los overrides `hibernate.default_catalog` y `hibernate.default_schema` se rechazan en mapas bound/final, incluidas claves bracket y customizers tardíos; no se adopta otro catálogo para validarlos.
