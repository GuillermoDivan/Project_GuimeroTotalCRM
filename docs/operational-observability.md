# Private operational events / Eventos operativos privados

## English

### Correlation and data boundary

Application-handled HTTP responses receive `X-Correlation-ID`. Exactly one
canonical lowercase UUIDv4 header is accepted; missing, duplicate, overlong or
invalid values are replaced with a random UUIDv4. Rejected input is neither
reflected nor logged. An opaque ID is a diagnostic key, never authorization.
Requests rejected by the HTTP parser before application filters may not have this
header. CORS/auth/body admission and rate-limit order remain unchanged relative
to each other; no permitAll, bearer policy or frontend storage is added.

The outer correlation filter scopes only its `crmCorrelationId` MDC key and
restores/removes it on every dispatch. ERROR/ASYNC dispatches reuse the same
request state; async completion and request-destroy fallback share an atomic
one-record guard. Arbitrary application executor tasks do not automatically
inherit thread MDC. A complete response/error yields one fixed-schema event
when local storage is enabled. Typed integer/date setters retain the safe header;
no-argument/explicit HTTP async paths keep response wrappers, and completion also
checks the actual response commit state:

`schema`, `event=http_completed`, UTC `at`, safe `correlationId`, an allowlisted
HTTP `method` (otherwise OTHER), numeric `status`, fixed `outcome`, bounded
`durationMs`. Route/URL/query, IP, username/email, payload, request/response
headers, JWT, SQL/datasource, exceptions and general MDC are **not** serialized.
Duration is monotonic; the shared injected UTC Clock supplies event/retention
time without changing authentication lifetimes. Exceptions after a committed
response retain its HTTP status with outcomeFAILED; uncommitted unhandled errors
are classified500. This is operational HTTP metadata, not a business audit log.

### Explicit local enablement and access

No general file appender/exporter/collector is installed. Existing framework INFO,
metrics and console logging remain separate. In particular, legacy SQL/error
console output is **not** copied to these files or claimed sanitized by this
feature. Do not export raw legacy console/Docker logs as safe operational events.

Host opt-in from `backend/`, with the existing local environment configured and
JDK21 selected for that process:

```text
# Set only for your process, then use the existing startup command:
SPRING_CONFIG_ADDITIONAL_LOCATION=file:../ops/local/observability-host.properties
sh ./mvnw spring-boot:run
# Windows uses mvnw.cmd; set the same variable for that shell/process.
```

The supplied file enables the sink at `logs/operational` relative to the process
working directory. Without opt-in the correlation header still works but private
event persistence/retention worker are disabled. A custom
`crm.operational-log.directory` is a local storage destination, not a public
browser setting or secret carrier. Do not place it in public assets/shared folders.
Default log directories are Git-ignored.

New directories must be owner-only0700 and event/control files0600 on POSIX;
Windows requires an owner-only ACL with no inherited grants to other principals.
No symlink path is adopted, no chmod of an unrelated existing directory or0644
fallback is used. Existing unsafe/misowned/unsupported storage fails startup with
a fixed diagnostic. Runtime storage failure emits one fixed error, disables new
event writes and never falls back to raw console/file output. Ownership, root
identity and active-file identity are rechecked; this is supervised local
protection, not an OS sandbox against the owner/administrator changing the FS.

Compose uses its own labelled `operational-logs` volume. The existing no-network
root init prepares only the volume root0700/UID10001; the non-root API creates its
own0600 files and stays Java PID1. API has the log volume read-write, unlike its
read-only secret config volume. Three owned volumes are inventoried; down retains
them and reset destroys them only by the existing ownership/ID checks. No log
data is placed in build args, environment or argv.

### Rotation, seven-day deletion and offline maintenance

New event segments are **at most1MiB**: measure the encoded row before append and
rotate before it would exceed that bound, or at one hour. No timestamp/age is
renewed. The bounded expiry reader can still read the previous one-row overshoot
(at most1MiB+1024), retaining young rows rather than discarding them. Generated segment names include their
creation epoch and the private store UUID, not request IDs or customer data.
Each event expires **168hours after its own UTC timestamp**. An old segment is
read only within its fixed size/schema bound: expired rows are removed, newer
rows retained by an atomic private replacement, or the empty segment deleted.
No younger row is discarded just because it shares a segment. Deletion uses the
injected Clock, not mutable filesystem mtime. Purge runs on startup, before
appends and every60seconds while enabled/running. Clock rollback, unknown files,
bad permissions/symlinks or an invalid store marker fail closed. Store marker and
writer lock contain no event data and are retained to identify the store.

No deletion occurs while the machine/application is off. To sweep an existing
host store while the app is stopped, using classes compiled by the normal build:

```text
# backend working directory, existing private store only:
java -cp target/classes com.Guimero.GestionTotal.Observability.OperationalLogMaintenance purge logs/operational
# own Compose run after down (requires its retained image/volume, no pull):
node scripts/local-stack.mjs purge-logs <run-uuid>
```

The Compose command creates/inventories a one-shot UID10001 container without
network, using the captured API image ID and exact own volume, then removes it.
It starts no API/DB/mail service. An active API/writer lock is refused; no PID is
killed and no scheduler/cron is installed on the host. Output is only
`OPERATIONAL_LOG_PURGE deleted=<segment-count>` or a fixed failure code, not paths/lines;
partial row pruning can therefore complete with zero whole segments deleted.
The seven-day policy applies only to this dedicated event store, not database,
mailbox, secret files, Docker logs, backups or other projects.

Effective-owner probing occurs in a separate owner-only temporary directory,
never as a foreign filename inside the store before writer-lease acquisition.
Refused maintenance therefore does not poison the writer's strict inventory.
The Windows NIO prerequisite probe found owner-only ACL support but a null
`BasicFileAttributes.fileKey`; that provider remains rejected, not replaced with
a guessed identity. Native Windows file-store compatibility is not claimed.
No OS/JNI/provider installation or broader ACL grant is performed.

See [local stack](local-stack.md) for startup/mailbox/status/down/reset and its
privacy boundary; [schema migrations](local-schema-migrations.md) for the existing
V1/V2 validation/recovery path. CRM test databases are disposable: backup is not
an authorization prerequisite. No dump/restore, exporter, remote operation,
license/titularity decision or production deployment is introduced here.

## Español

Respuestas HTTP que alcanzan los filtros reciben `X-Correlation-ID`: se acepta
sólo unUUIDv4canónico/minúsculo; ausente/duplicado/inválido/PII/CRLF se sustituye
sin reflejar/loguear el dato rechazado. Rechazos del parserHTTP previos a la app
pueden no llevarlo. No es autorización ni se cambia admisión/perímetro/roles.
MDC se limita a su propia clave por dispatch; error/async comparten estado y
registroúnico; no propagación automática a cualquier executor de negocio.
Settersint/date ywrappersasync conservanID; completion coteja también isCommitted
real, no únicamente callback delwrapper. No modifica status yaenviado ni auth.

El evento dedicado contiene sólo schema/event/UTC/correlationId/métodoallowlist/
status/outcome/duración. Se omite ruta para no serializar URLs/IDsdinámicos,
cuerpos, IP, PII, headers, tokens, SQL, datasource oThrowable. FrameworkINFO/
métricas/consolalegacy se conservan aparte: **no se vuelcan/sanean históricos de
Hibernate en este archivo**, ni se exportan como prueba de privacidad.

Habilitaciónhost explícita con el archivo y comandos anteriores; por defecto
sinopt-in no se persiste. POSIX0700/0600 o ACLWindows sóloowner, sin grants
heredados/0644fallback/symlinks; almacenamiento inseguro falla claro. Fallo de
escritura emite código fijo y bloquea nuevos eventos, sin rawfallback. EnCompose,
initpropio prepara volumen `operational-logs` paraUID10001 y API sigue no-root/
PID1. Tresvolúmenes propios; down conserva/reset retira por propiedad, no prune.

Nuevossegmentos **≤1MiB**, midiendo filaantesdeappend/rotando antesdesuperarlo,
o a1hora; edad/timestamps intactos. Reader admite excesoacotado del formato previo
(≤1MiB+1024) para conservarfilasjóvenes. Vencimiento de **cadaevento** a168h desde sutimestampUTC,
con Clockinyectado, no mtime. Segmentoviejo se poda dentro del límiteesquema/tamaño:
filasvigentes se conservan con reemplazoatómicoprivado o se borra segmentovacío.
Limpieza inicio/antesdeappend/cada60s activa, sin adelantar borrado de filasnuevas. No cron
host ni borrado con máquinaapagada; la purga manual offline anterior usa lock
exclusivo/owner y devuelve sólo conteo/código, no líneas. Un API/writeractivo se
rechaza. Esta política no borra DB, correos, secretos o logslegacy ni incorpora
exportador, restore/dump/licencia/remoto. Los runbooks enlazados describen la
operación local/migración/eliminación existente, no certifican runtime ni QA.

Probeowner sólo en directorio temporalprivado fuera delstore; no introduce
archivosajenos antesdellease. PrerrequisitoNIOWindows observado: ACLowner-only
correcta pero fileKeynull; se conserva rechazo, no compatibilidadfalsa ni
identidadinventada/helperOS/ACLmásamplia. Resolución requiere contrato/provider
verificable coordinado, sin borrar/relajar privacidad oretención.
