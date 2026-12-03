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
The operator itself rejects configured NODE_OPTIONS/NODE_DEBUG/DEBUG before any
operation, without echoing values; this is a supported-runtime prerequisite, not
a sandbox that can undo code already loaded by Node startup flags.

```text
node scripts/local-stack.mjs up
# Optional bounded-memory profile for this run:
node scripts/local-stack.mjs up --low-memory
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

The optional `--low-memory` profile applies per-container limits of 192 MiB for
secret initialization, 512 MiB for MySQL, 256 MiB for mail and 768 MiB for the
API. It also limits the Java heaps to 64 MiB for initialization and mail and
256 MiB for the API. The profile is stored and checked for that run. These
limits do not include image builds, Angular, the browser or all Docker Desktop
overhead, and therefore do not guarantee any amount of free host memory.
For MySQL health checks, this profile copies the mounted credentials into a
private temporary file in the container's RAM-backed `/dev/shm`, then removes it.
If the health-check process is forcibly killed, the file can remain there until
the container is removed.

### Network, migration and health contracts

MySQL owns the stack's network namespace; API and mail share **only that network**,
not PIDs/filesystems. JDBC uses genuine127.0.0.1:3306 inside it. API8080 and mailbox
8025 are published **only on host127.0.0.1** by the namespace owner. There is no
relay, host networking, privileged DinD or new browser hostname. Mail1025 remains
unpublished. The own network is explicitly a **non-internal bridge with outbound
egress** for API/MySQL/mail. It is not an egress isolation boundary. SMTP remains
configured to the local RAM capturer; enabling network egress does not configure
an external mail provider. No ingress/proxy service or host firewall/NAT/network
administration is introduced.

Before first start, the operator validates the own bridge's run/project labels,
name, driver and non-internal policy, namespace sharing, and requested bindings.
After MySQL starts, it also requires actual `NetworkSettings.Ports` bindings to
match **exactly127.0.0.1** and the selected API/mailbox/optionalDB ports. Exposed-only
3306/33060 entries with null bindings are not host publications. Missing effective
bindings fail with `PORT_PUBLICATION_NOT_EFFECTIVE`, never health-based success.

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
READY now requires **internal health plus effective bindings and host HTTP**.
Once the internal checks pass, the operator performs exactly one GET from its own
host context to127.0.0.1:8080/actuator/health (401 plus its single synthetic UUID
correlation header) and127.0.0.1:8025/health (200, constantUP). It rechecks namespace
and bindings before declaring `INTERNAL_HEALTH_AND_HOST_HTTP`. No JWT, account,
credential or private endpoint body is used to bypass auth;401 alone is not DB
health. There is no redirect, proxy or HTTP retry. Both checks have an absolute5s
deadline,8KiB headers and16KiB body bound, no pooled agent or environment-proxy
configuration. API bodies are discarded and mail bytes are compared only withUP.
Timeout/cancellation destroys only the
captured own ClientRequest/response and awaits close before cleanup. Failure
remains `PUBLISHED_HTTP_NOT_READY` with a closed cause code, never raw payload.

Run the operator on the **native Windows or Linux host whose localhost receives
Docker's publications**. A client inside an unrelated container has a different
loopback; mounting a Docker socket does not make it host-equivalent. Such a client
must fail the host proof, not switch URL/host-network/alias/proxy or claim Linux
native acceptance. The checks define startup readiness, not business-flow or
cross-platform QA acceptance; `status` reports recorded phase/current service
metadata and does not rerun the host HTTP proof.

New ledgers use schema2/operator2 and `LOCAL_BRIDGE_EGRESS`, and include the operator
source hash. Old/unknown ledger-policy versions fail closed before operations:
they are not silently migrated, rewritten or adopted. Existing private evidence
is preserved; the command is not an automatic legacy resource administrator.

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
`http://localhost:8080/api`. Usar los comandos anteriores desde raíz;
`up` devuelve el UUID para `status`, `down` y `reset`. Docker/Compose deben
estar disponibles; no se instala/reinicia el host.
Versiones observadas por separado: Windows5.5.1 (no v2) y Linux2.39.4; metadata
de versión no certifica operación. Allowlist técnica incluye ProgramFiles y
ProgramData/variantes sin distinguir mayúsculas, no entorno DB/mail/DEBUG/JVM/Node
ni tokens del operador.
El propio operador rechaza NODE_OPTIONS/NODE_DEBUG/DEBUG configurados antes de
operar, sin imprimir valores; no es sandbox ni deshace código ya cargado porNode.

Antes de `up`,8080/4200/8025 deben estar libres; no reutilización, kill o cambio
silencioso de URL. Arrancar Angular después. DB no publica puerto host salvo
`--db-port <puerto propio>`, nunca3306; no toca un MySQL ajeno. Credenciales
sintéticas se generan en archivos ignorados por run y se montan sólo en runtime.
No leer/copiar `backend/.env`, no secretosbuildargs/argv, no imprimir
`compose config`/entornos/logs como evidencia segura. La plantilla sólo documenta.

El perfil optativo `up --low-memory` limita cada contenedor: 192 MiB para la
inicialización, 512 MiB para MySQL, 256 MiB para correo y 768 MiB para la API.
Los heaps Java quedan limitados a 64 MiB para inicialización y correo y 256 MiB
para la API. El perfil se guarda y comprueba para esa ejecución. No limita la
construcción de imágenes, Angular, el navegador ni todo el consumo de Docker
Desktop, por lo que no garantiza una cantidad de memoria libre en el host.
Para verificar MySQL, este perfil copia las credenciales montadas a un archivo
temporal privado en `/dev/shm` del contenedor y luego lo elimina. Si se termina
forzosamente el proceso de salud, el archivo puede permanecer en memoria hasta
que se elimine el contenedor.

Se crea/inventaría antes de iniciar/SQL, con labels/IDs/daemon propios; arranque
con init de secretos previo y arranque MySQL→mail→API/deadlines reales. Compilación Maven3.9.16 sin tests,
JDK21 e imágenes fijadas arriba; descargas sólo en imagen. `down` conserva el
volumenDB/configprivadaAPI/eventosoperativos; `reset` retira los tres volúmenes propios y no recrea automáticamente.
Un nuevo `up` es otro namespace/base. DBCRMdescartable no exige backup como
permiso. Sin prune/borrados globales/kill por PID o puerto. Se conservan fallo
primario y secundarios de cleanup, sin llamar exitoso al cierre incierto/forzado.

API/mail comparten sólo red de MySQL: JDBCloopback auténtico, sin relay ni quitar
guardas051. Perfil único `local-migrated` con V1/V2/validate, sin fallback
update/repair/clean/baseline ni modificar defaults main/H2. Red propia **bridge no
interna con egress habilitado** paraAPI/MySQL/mail, no aislamiento de salida.
SMTP1025 sigue configurado al capturadorRAMlocal, sin configurar proveedor externo.
API8080/buzón8025 publicados sólo en127.0.0.1; no ingress/proxy nuevo ni cambios
globales firewall/NAT/hostnetwork. Antesdestart se cotejan labels/driver/namespace/
bindings solicitados; despuésstart también bindings efectivosNetworkSettings.Ports
exactos127 y puertos elegidos. Exposed3306/33060null no es publicación extra;
ausencia real fallaPORT_PUBLICATION_NOT_EFFECTIVE, no éxito porhealthinterno.
HealthDB autentica/SELECT1 en su schema; healthAPI consulta ActuatorJMX local del
JVMpropio con probes de readiness habilitados, más respuesta de su listener
HTTPprotegido127.0.0.1:8080, sin credencialesHTTP/ADMINseed/permitAll. HTTP401 sólo
prueba listener, nunca saludPASS aislado; body se descarta. READY requiere ahora
**salud interna+bindings efectivos+HTTP desde host**: unaGET127:8080/actuator/health
401/correlaciónUUIDsintética exacta y unaGET127:8025/health200/UP, luego recotejo
namespace/bindings. Sin credenciales/bypass/redirect/proxy/retryHTTP. Cada petición
tiene5s absolutos/headers8KiB/body16KiB/agentfalse/proxyambientaldesactivado;
bodyAPI descartado ymail sóloUP.
Cancel/timeout destruyen únicamente ClientRequest/response capturados y esperan
close antesdecleanup. FalloPUBLISHED_HTTP_NOT_READY conserva código cerrado sin
mensajes/headers/bodyraw. ElscopeINTERNAL_HEALTH_AND_HOST_HTTP no acredita negocio.
JMX sólo expone health y no tiene puerto remoto publicado. No demuestra browser.

Operador enhost **Windows/Linuxnativo** cuyo localhost recibe el mapeoDocker.
Loopback de un contenedorcliente distinto no es el host por montar socketDocker:
debe fallar la prueba, sin alias/hostnetwork/proxy oLinuxPASS ficticio. `status`
informa fase registrada/servicios actuales, no repite pruebaHTTP. Ledger nuevo
schema2/operator2/LOCAL_BRIDGE_EGRESS yhash deoperador; versiones/políticasantiguas
o desconocidas se rechazan antes de operar, sin adoptar/migrar/evidenciaborrada.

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
