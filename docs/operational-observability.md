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

**Storage prerequisite — before host opt-in or host maintenance:** the provider
must expose verifiable owner-only permissions and stable file identity. The
current native Windows NIO provider returns a null `BasicFileAttributes.fileKey`
even with an owner-only ACL; the store intentionally rejects it fail-closed
(`PRIVATE_OPERATIONAL_LOG_STORAGE_UNSAFE`). Do not enable host persistence or run
the host purge command on that provider. chmod/ACL changes, Node flags or a
different shell do not supply the missing identity; no identity guess, broader
ACL, native helper/provider installation or privacy fallback is offered.

**Use the supported Linux-container volume route**, also when operating Docker
Desktop from native Windows: Compose initializes `operational-logs` for UID10001
and enables persistence inside the Linux API container. This does not claim
native Windows file-store support or native Linux-host equivalence from a Linux
controller container. See the verification sequence below and the
[local stack runbook](local-stack.md).

The following **host-only alternative applies only to an eligible, verifiable
filesystem**. From `backend/`, with the existing local environment configured and
JDK21 selected for that process, the shell prefix applies the opt-in to this
startup command only:

```text
# backend/, eligible filesystem only:
SPRING_CONFIG_ADDITIONAL_LOCATION=file:../ops/local/observability-host.properties sh ./mvnw spring-boot:run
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

### Verify the supported stack and maintain only its store

Run these existing commands from the **repository root**, using the UUID printed
by `up` for every subsequent operation:

```text
node scripts/local-stack.mjs up
node scripts/local-stack.mjs status <run-uuid>
# Stop the API before offline maintenance; retain its own three volumes:
node scripts/local-stack.mjs down <run-uuid>
node scripts/local-stack.mjs purge-logs <run-uuid>
# Optional, destructive cleanup of that run's retained DB/config/event volumes:
node scripts/local-stack.mjs reset <run-uuid>
```

Startup `READY scope=INTERNAL_HEALTH_AND_HOST_HTTP` requires internal DB/API/mail
health, effective loopback-only Docker bindings, host API401 with its single
synthetic correlation UUID echoed, and mailbox200/constantUP. API401 alone is not
DB health or permission to bypass authentication. `status` reports the recorded
phase/current service metadata, not a fresh host HTTP probe. The operator belongs
on the native host whose127.0.0.1 receives Docker's publications; an unrelated
container's loopback is not that host. No Linux-host acceptance is inferred from
running a Linux controller. The own bridge permits egress; SMTP remains the local
RAM capturer, not an externally configured provider.

Do not print/copy event rows, mailbox links, credentials or raw logs to verify
privacy. Use the closed status/diagnostic metadata and the field/retention
contract in this guide; a matching correlation ID or a successful startup is not
universal evidence that legacy logging is sanitized. `purge-logs` rejects a
running API with `LOG_WRITER_ACTIVE`, without killing it. After `down`, a successful
purge reports `OPERATIONAL_LOG_PURGE deleted=<segment-count>` alongside closed
operator progress/diagnostic metadata: zero can mean
there were no fully expired segments, or expired rows were pruned while young rows
remained. It is not a count of removed rows. `reset` destroys the own store; it is
not a retention check and does not need a backup as an authorization prerequisite
for these disposable CRM resources.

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

No deletion occurs while the machine/application is off. On an eligible host
filesystem meeting the prerequisite above, sweep an existing store while the app
is stopped, using classes compiled by the normal build:

```text
# backend working directory, existing private store only:
java -cp target/classes com.Guimero.GestionTotal.Observability.OperationalLogMaintenance purge logs/operational
```

Compose offline maintenance instead uses the `purge-logs` command from the
**repository root**, after `down`, as in the sequence above;
it requires that run's retained image/volume and performs no pull.

The Compose command creates/inventories a one-shot UID10001 container without
network, using the captured API image ID and exact own volume, then removes it.
It starts no API/DB/mail service. An active API/writer lock is refused; no PID is
killed and no scheduler/cron is installed on the host. The maintenance result is
`OPERATIONAL_LOG_PURGE deleted=<segment-count>` or a fixed failure code, not paths/lines;
the operator can also emit closed progress/diagnostic metadata.
Partial row pruning can therefore complete with zero whole segments deleted.
The seven-day policy applies only to this dedicated event store, not database,
mailbox, secret files, Docker logs, backups or other projects.
It is also distinct from any separately configured CI artifact retention policy;
this local event feature does not authorize or perform artifact upload.

Effective-owner probing occurs in a separate owner-only temporary directory,
never as a foreign filename inside the store before writer-lease acquisition.
Refused maintenance therefore does not poison the writer's strict inventory.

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

### Prerrequisito antes de habilitar o purgar en host

**El proveedor debe ofrecer permisos owner-only e identidad de archivo
verificables.** El NIO nativo Windows actual devuelve `fileKey=null` aunque la ACL
sea correcta: el rechazo `PRIVATE_OPERATIONAL_LOG_STORAGE_UNSAFE` es intencional.
No ejecutar el opt-in/purga de host en ese proveedor. chmod, ampliar ACL, flagsNode
o cambiar de shell no aportan identidad; no fallback, identidad inventada ni
instalación de helpers/proveedores nativos.

**Ruta soportada: volumen en contenedores Linux**, también con Docker Desktop
operado desde Windows nativo. Init prepara `operational-logs` paraUID10001 y API
Linux persiste allí. No promete filestore Windows nativo ni equivale a validar un
hostLinux por ejecutar un controladorLinux. La alternativa host del ejemplo
requiere filesystem verificable/JDK21 y se ejecuta desde `backend/`; el prefijo
de shell aplica la variable sólo al proceso de arranque mostrado.

Habilitaciónhost explícita sólo tras cumplir ese prerrequisito; por defecto
sinopt-in no se persiste. POSIX0700/0600 o ACLWindows sóloowner, sin grants
heredados/0644fallback/symlinks; almacenamiento inseguro falla claro. Fallo de
escritura emite código fijo y bloquea nuevos eventos, sin rawfallback. EnCompose,
initpropio prepara volumen `operational-logs` paraUID10001 y API sigue no-root/
PID1. Tresvolúmenes propios; down conserva/reset retira por propiedad, no prune.

### Verificación y purga de la ruta Docker

Seguir los comandos `up → status → down → purge-logs → reset` mostrados arriba
desde la **raíz del repositorio**, siempre con el UUID que devolvió ese `up`.
`reset` es opcional y destructivo: retira los tres volúmenes propios DB/config/eventos; no es
una comprobación de retención. `down` los conserva para purga offline.

`READY scope=INTERNAL_HEALTH_AND_HOST_HTTP` exige salud interna DB/API/mail más
bindings efectivos127, APIhost401/unUUIDsintético eco y mailbox200/UP.401 aislado no
prueba saludDB ni habilita bypass. `status` muestra fase registrada/servicios
actuales, sin repetir HTTP. Ejecutar el operador en el host nativo cuyo127 recibe
los puertos Docker, no asumir que loopback de otro contenedor es el host ni
afirmar validaciónLinuxnativa desde un controlador. La bridge permite egress;
SMTP sigue al capturadorRAMlocal, no a un proveedor externo configurado.

No imprimir/copiar filas, enlaces del buzón, credenciales o rawlogs para demostrar
privacidad. Usar metadata cerrada y los contratos de campos/edad; arranque correcto
o correlación coincidente no sanea logginglegacy. `purge-logs` con APIviva rechaza
`LOG_WRITER_ACTIVE`, sin matarla. Después de `down`, el resultado de mantenimiento es
`OPERATIONAL_LOG_PURGE deleted=<segment-count>`, junto a metadata cerrada del operador:
0 puede ser ausencia de segmentos
enteros vencidos o poda de filas viejas conservando jóvenes, no cantidad de filas
borradas. La CLIJava de host se ejecuta desde `backend/` sólo sobre store existente
en un proveedor elegible; no mezclar ese cwd con los comandosNode de raíz.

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
Los7días locales no son la política separada de artefactosCI ni autorizan upload.

Probeowner sólo en directorio temporalprivado fuera delstore; no introduce
archivosajenos antesdellease. Se conserva el prerrequisito de identidad verificable
sin relajar privacidad/retención ni inventar compatibilidad por configuración.
