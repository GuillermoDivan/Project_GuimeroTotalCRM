# Local stack / Stack local

## English

This is a **local linux/amd64** Docker Compose path for the existing API, a new
owned MySQL8.0.36 database and a small Java21 RAM SMTP capture. It is not a
production deployment, CI runner or replacement for the validation commands.
The Angular application remains on the host with Node24.14.1/npm11.11.0 and the
unchanged browser API URL `http://localhost:8080/api`.

### Requirements and commands

Use the repository root, Node24.14.1, Docker CLI with a Compose plugin and an already running
local Linux Docker daemon. These commands do not install/reconfigure the host or
start Docker Desktop. Ports8080,4200 and8025 must be free before `up`; an occupied
port is rejected, never reused/killed or silently remapped. Start Angular **after**
the stack. MySQL is not published to the host by default, so a3306 listener is
irrelevant and is never adopted.

Versions independently observed: Windows Compose5.5.1 and Linux Compose2.39.4;
5.5.1 is not v2. Version detection alone does not validate stack operation.
The infrastructure-only child environment includes ProgramFiles/ProgramData
variants, matched case-insensitively, for native Windows plugin discovery. It
does not inherit DB/mail/DEBUG/JVM/Node options or tokens.

```text
node scripts/local-stack.mjs up
# Optional own host DB port, not3306,8080,4200 or8025:
node scripts/local-stack.mjs up --db-port 13306
node scripts/local-stack.mjs status <run-uuid>
node scripts/local-stack.mjs down <run-uuid>
node scripts/local-stack.mjs reset <run-uuid>
node scripts/local-stack.mjs purge-logs <run-uuid>
```

`up` prints the run UUID. It generates synthetic private credentials under the
ignored `reports/local-stack/<run>/secrets/`, then builds/creates stopped services,
inventories their IDs/labels/images/destinations **before start/SQL**, runs the
one-shot secret init, then starts MySQL→mail→API with actual health deadlines. Build/package skips tests; it can
download the pinned JDK image and declared Maven3.9.16/project dependencies into
image layers. No host `.env` or secret build argument is used. The template
`ops/local/stack.env.example` is documentary; do not source it or store real
credentials in a versioned file. Never export `docker compose config`, container
environment inspection or raw application/build logs as safe evidence.

`status` returns only closed service/health metadata. `down` stops/removes the
recorded own services (including the exited init) and network, preserving the DB
private API-config and operational-log volumes. `reset` additionally removes all three proven own
volumes (discardable CRM data; no backup prerequisite).
It does **not** restart/recreate automatically: a later `up` is a new run/database.
No prune, global remove, host PID/port kill or adoption by port/name exists.
Failure/cancellation preserves the primary exit separately from cleanup errors;
`up` attempts own-resource cleanup. Incomplete/forced API shutdown is reported,
not a graceful-pool-close certificate. Retained Docker images are build caches,
not live services; the commands do not globally delete images.

### Network, migration and health contracts

MySQL owns a private network namespace; API and mail share **only that network**,
not PIDs/filesystems. JDBC uses genuine127.0.0.1:3306 inside it. API8080 and mailbox
8025 are published **only on host127.0.0.1** by the namespace owner. There is no
relay, host networking, privileged DinD or new browser hostname. Mail1025 remains
unpublished. The internal network provides no provider SMTP egress.

The API activates exactly `local-migrated`: existing FlywayV1/V2, recursive SQL
manifest/physical/history checks and Hibernatevalidate remain unchanged. Each run
has its own initially empty `crm057_<uuid>` schema/ALL-on-schema account. No
automatic baseline/repair/clean/update fallback, existing host database adoption
or modification of main/H2 defaults occurs. Runtime secrets use Compose files
and Spring configtree, not argv/environment values. Docker itself still has
access to those files; this is supervised local isolation, not a production
secret-management system. Host secret files remain0600/owned by the invoking user.
The separate `secret-init` container runs a bounded Java21 copy as root, with no
network, into the own `api-secrets` volume: directory0700 and files0400 owned by
UID/GID10001. It also prepares the dedicated operational-log volume root0700/UID10001. It never chmods/chowns the host sources or relies on Compose uid/mode
remapping a file bind. API mounts only that volume read-only at
`/run/crm-secrets/` and imports configtree there after init exit0. API remains
USER10001:10001, with Java as PID1. Four service containers and
three labelled volumes are inventoried. Actual Linux UID/mount behavior still needs
operational validation; compilation/config parsing does not certify it.

Docker CLI stdout **and** stderr originals are captured in bounded combined16MiB
RAM, with streaming strict UTF8 and EOF validation before projecting stdout.
Overflow, malformed/truncated UTF8 or missing EOF fail closed, never export a
clean prefix. Presence of stderr is announced immediately as UNCLASSIFIED bytes,
including when Docker exits0; final counts/exit/capture state are recorded as
closed `commandCapture` metadata, not original messages. Unclassified diagnostics
are not silently labelled harmless warnings or an exportSAFE certificate. Raw
streams are never persisted/forwarded. Deadlines still wait for actual own CLI
close and preserve primary versus cleanup failures.

DB health authenticates with a private client-options file and runs `SELECT 1`
against its selected schema; it is not merely `mysqladmin ping`. API health calls
the actual Actuator Health MBean through the own Java21 application's **local**
management connector (image-created PID1, same UID/PID namespace). It accepts
only statusUP, with readiness probes enabled, plus a response from its own
127.0.0.1:8080 protected HTTP health listener. Unknown/unavailable representation
fails closed. Only health is
exposed in JMX; no remote JMX port is configured/published. HTTP
`/actuator/health` remains authenticated:401 proves only a serving protected HTTP
listener and is **not** health/readiness success on its own; its body is discarded,
and no ADMIN account, JWT or new permitAll is introduced. Health includes the
configured DB and local mail indicators, not a browser business-flow test.
READY explicitly means **internal health/readiness plus servlet response**, not
verified host publication/NAT reachability. Host HTTP remains a separate check;
this criterion does not change networks, egress, firewall, proxy or browser URL.

Mail capture uses the same pinned Java21 base, with no external service/library.
Open `http://localhost:8025/` to list up to8 messages (64KiB each) held in RAM;
follow `/messages/<id>` to read the private confirmation link/body. Payloads are
not printed or persisted by the capturer. A full mailbox returns451; restart or
reset the own stack to empty it. These local messages/URLs are sensitive: do not
publish them, screenshots, browser storage, raw Docker logs or secret files.

Images: MySQL8.0.36 digest `a532724022429812ec797c285c1b540a644c15e248579c6bfdf12a8fbaab4964`;
Temurin21.0.12_8-jdk-jammy linux/amd64 manifest
`4cfc63a7118da9267c17e2c988e1599d83d5d64a3832a760f0e77c7e8f6b29f7`.
Changing a pin is an explicit source change, not a `latest` refresh.

## Español

Recorrido Docker Compose **local linux/amd64** para API existente, MySQL8.0.36
propio y capturador SMTPJava21 en RAM. No despliega producción/CI ni sustituye
pruebas. Frontend sigue en host Node24.14.1/npm11.11.0 y conserva
`http://localhost:8080/api`. Usar los cinco comandos anteriores desde raíz;
`up` devuelve el UUID para `status`, `down` y `reset`. Docker/Compose deben
estar disponibles; no se instala/reinicia el host.
Versiones observadas por separado: Windows5.5.1 (no v2) y Linux2.39.4; metadata
de versión no certifica operación. Allowlist técnica incluye ProgramFiles y
ProgramData/variantes sin distinguir mayúsculas, no entorno DB/mail/DEBUG/JVM/Node
ni tokens del operador.

Antes de `up`,8080/4200/8025 deben estar libres; no reutilización, kill o cambio
silencioso de URL. Arrancar Angular después. DB no publica puerto host salvo
`--db-port <puerto propio>`, nunca3306; no toca un MySQL ajeno. Credenciales
sintéticas se generan en archivos ignorados por run y se montan sólo en runtime.
No leer/copiar `backend/.env`, no secretosbuildargs/argv, no imprimir
`compose config`/entornos/logs como evidencia segura. La plantilla sólo documenta.

Se crea/inventaría antes de iniciar/SQL, con labels/IDs/daemon propios; arranque
con init de secretos previo y arranque MySQL→mail→API/deadlines reales. Compilación Maven3.9.16 sin tests,
JDK21 e imágenes fijadas arriba; descargas sólo en imagen. `down` conserva el
volumenDB/configprivadaAPI/eventosoperativos; `reset` retira los tres volúmenes propios y no recrea automáticamente.
Un nuevo `up` es otro namespace/base. DBCRMdescartable no exige backup como
permiso. Sin prune/borrados globales/kill por PID o puerto. Se conservan fallo
primario y secundarios de cleanup, sin llamar exitoso al cierre incierto/forzado.

API/mail comparten sólo red de MySQL: JDBCloopback auténtico, sin relay ni quitar
guardas051. Perfil único `local-migrated` con V1/V2/validate, sin fallback
update/repair/clean/baseline ni modificar defaults main/H2. Red interna y SMTP1025
propio, sin proveedor externo. API8080/buzón8025 publicados sólo en127.0.0.1.
HealthDB autentica/SELECT1 en su schema; healthAPI consulta ActuatorJMX local del
JVMpropio con probes de readiness habilitados, más respuesta de su listener
HTTPprotegido127.0.0.1:8080, sin credencialesHTTP/ADMINseed/permitAll. HTTP401 sólo
prueba listener, nunca saludPASS aislado; body se descarta. READY significa
salud/readiness+servlet internos, no publicaciónHTTP desde host comprobada.
Sin cambios de red/egress/firewall/proxy/URL para sustituir esa validación.
JMX sólo expone health y no tiene puerto remoto publicado. No demuestra browser.

Buzón `http://localhost:8025/`, hasta8mensajes/64KiB en RAM; no logs/persistencia
de payloads. Mensajes/enlaces/secretos son privados; no exportar capturas o logs.
Con buzón lleno devuelve451 y se vacía al reiniciar/retirar el componente propio.
Los manifests de operación identifican recursos/configuración sin datos de correo.

Los archivoshost de secretos conservan0600 ysu propietario; un contenedor propio
`secret-init` root/transitorio/sinred copia sólo DB_PASSWORD/JWT_SECRET al volumen
`api-secrets` (directorio0700,archivos0400,UID/GID10001). No cambiahost ni asume que
Compose remapee permisos de binds. APIlee esecfgTreevolumenread-only en
`/run/crm-secrets/`, sigueUSER10001 yJVMpropioPID1; saludJMX/HTTPprotegido/051intactos.
Inventarioincluyecuatrocontenedoresdeservicio/tresvolúmenes; la semánticareal deUID/mounts no
se certifica desdejavac/configquiet.

El wrapper capturaoriginalRAM deambosstreams (16MiBcombinados),UTF8estricto/EOF,
sinprefijosCLEAN poroverflow/truncación. Stderrseanunciainmediatamenteporbytes y
categoríaUNCLASSIFIED,tambiénexit0; ledgerretiene sólo commandCapturecerrada
(contadores/exit/estado), nuncamensajesraw ni clasificacióninocua inventada.
No cambiadeadlines,esperacloseCLIreal ni separaciónfalloprimario/cleanup.

Private correlated events are enabled only in this local configuration. Their
owner-only file store rotates and purges by the selected168h policy; no general
file appender/exporter captures legacy SQL logs. Offline `purge-logs` uses a
separately inventoried no-network maintenance container, not a host task. See
[operational events](operational-observability.md) for fields, retention and limits.

Los eventos correlacionados se habilitan en esta configuraciónlocal con archivos
owner-only, rotación/purga168h, sin appendergeneral/exportador deSQLlegacy.
`purge-logs` offline usa contenedorpropio inventariado/sinred, no tarea dehost;
ver [eventosoperativos](operational-observability.md) para política/campos/límites.
