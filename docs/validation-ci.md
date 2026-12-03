# Reproducible validation CI / CI de validación reproducible

## English

### Entry points and scope

`.github/workflows/validation.yml` defines **manual `workflow_dispatch` only** on
GitHub-hosted **ubuntu-24.04 x64** and **windows-2025 x64**. There are no push/PR
triggers, deployment credentials, `pull_request_target`, branch protection changes
or automatic publication. GitHub's dispatch UI requires the workflow to exist on
the default branch. A source file is not a remotely executed check or merge rule.
Only one run of this workflow per reference remains active: a new dispatch cancels
an earlier run on the same reference. Group names are case-insensitive. The
configuration retains the two-platform matrix and its checks.

Both the workflow and a prepared local checkout use the same closed adapter:

```text
node scripts/ci.mjs run
node scripts/ci.mjs verify
```

`run` is an **execution command**, not a configuration check: it explicitly prepares
dependencies, then invokes existing producers, tests and builds. Select an existing
full **Temurin21.0.12+8**, **Node24.14.1/npm11.11.0** in process JAVA_HOME/PATH first. The GitHub setup action selects this build with Adoptium’s exact metadata version `21.0.12+8.0.LTS`.
No host-global tool installation or environment reset occurs. Missing/mismatched
tools fail, not silently upgrade. Preparation downloads the existing Maven3.9.16
wrapper archives with their current checksum contract, runs locked `npm ci`, and
on Linux obtains the existing digest-pinned MySQL8.0.36 image for the local daemon.
On Windows it prepares the existing Gitleaks8.30.1 official ZIP/config/license,
verifying the current repository pins; the audit rechecks its assets. No repository
history scan is included; the closed scanner mode is `worktree`.

Preparation/validation are deliberately **not run by YAML parsing or node --check**.
A fresh checkout/run directory is required: `reports/ci055/<platform>` is created
exclusively, never overwritten/adopted as current evidence.
`platform` records linux-x64/windows-x64; it does not mislabel a local Windows host
as a Windows2025 hosted runner. A private origin receipt binds the exported run,
source and, in Actions, run/attempt/commit hashes; it is not a signed attestation.
Do not delete another live run's reservation to restart. Approximate budgeting: allow10–20minutes for a
cold dependency preparation, then30–60minutes for enabled native layers; the workflow
has a90minute platform ceiling. These are budgets, not measured CI durations or
permission to retry a failed producer. Abrupt cancellation/runner loss may interrupt
private producer cleanup; no ordered shutdown is inferred from a vanished job.

### Gates and platform differences

The adapter calls `scripts/qa.mjs` for backend/default, MySQL-IT, frontend unit,
mock/H2 browser, privacy backend and the existing business API/browser commands.
It does not reproduce their tests, supply arbitrary commands/flags or unhold their
source phase. Node controls select all current `scripts/*.test.mjs`, with no
omissions added for CI. Test files run one at a time to limit resource contention;
the adapter still rejects failures, cancellations and skips. Defaults still include the existing observability/refresh
tests; this workflow does not repair or accept their failures.

| Layer | Linux | Windows | Required gate |
|---|---|---|---|
| Backend lint | required | required | `validate -Pci-lint`, no tests |
| FE typecheck/format/build | required | required | locked TypeScript `--noEmit`, existing Prettier `--check src`, Angular build |
| Node controls / backend default | required | required | actual nonzero inventory, zero failure/skip; default JaCoCo instruction/line/branch≥81% |
| FE unit / mock and H2 browser | required | required | existing producer source holds remain BLOCKED, not skipped success |
| MySQL-IT / privacy backend / business API/browser | required | not applicable | Linux Docker only, original lifecycle/identity/report gates |
| Secret scan | required but BLOCKED | required | existing scanner is Windowsx64 only; no substitute Linux engine/policy |

Checkstyle is **opt-in** Maven plugin3.6.0 with Checkstyle10.26.1 (Java21 parsing),
using `config/checkstyle/ci.xml`: final newline, no wildcard/redundant/unused imports,
including Java main/test sources. It has no suppressions, baseline exclusions or
automatic edits. Lint violations fail visibly; do not format application code merely
to make this job green. Outside `-Pci-lint`, the backend lifecycle is unchanged.

```text
# Static checks only; choose JDK21 for this process:
sh backend/mvnw -f backend/pom.xml validate -Pci-lint -Dmaven.test.skip=true -DskipTests
# Windows equivalent: backend\mvnw.cmd -f backend/pom.xml validate -Pci-lint -Dmaven.test.skip=true -DskipTests
node --check scripts/ci-validation.mjs
```

Source-held layers are BLOCKED **before effects**; they remain required. In this
source version frontend/browser/MySQL-IT legacy holds prevent a complete green
matrix. The frontend unit receipt consumer checks run identity, unique passing cases,
coverage, build, privacy and cleanup; it has not yet been validated with an admitted
native frontend run. The producer checks the dependency installation before the run;
the adapter does not independently hash it again afterwards. Browser receipt checks
bind cases, browser identity and fixture cleanup, but have only synthetic tests so far;
they have not been validated against an admitted native browser run.
The readiness marker is associated with the child stream that emitted it; it is not,
by itself, proof that the child owns the listening port.
A failed/incomplete resource cleanup stops
subsequent native test layers; independent static results remain visible. Existing
business commands use their own closed controls; CI adds no control bypass.
Zero tests, required skips, missing coverage or coverage below81% never become PASS.
`fail-fast: false` retains both platform outcomes. There is no `continue-on-error`;
the final aggregate also fails for failed, blocked, incomplete or cancelled jobs.

### Evidence and privacy boundary

Product subprocesses receive infrastructure allowlists, not the Actions token,
repository/deploy secrets, arbitrary DB/SMTP/JVM/Node/DEBUG configuration or a
caller-selected executable. Original stdout **and** stderr are captured with the
existing `OriginalOutputCapture`: combined16MiB RAM, fatalUTF8, both EOFs required.
Only fixed diagnostics/counts are printed; raw logs/messages are not streamed to
the job console or written by this capture. Existing producers may create private
intermediates; those are not upload inputs.

Only `reports/ci055/<platform>/export/summary.json` can be uploaded. It contains an
exact schema of enum layer/platform/status/reason, boolean required, bounded counts,
exit codes, basis-point coverage and SHA256 identities/source/run bindings. No test
names, usernames, paths, XML, logs, stack traces, source, payloads, headers, secrets,
`.env`, DOM/screenshots/videos/traces or arbitrary strings are exported. Unknown or
unparsed receipts, duplicateJSONkeys, symlinks, changed file identity/source,
stale/foreign run, invalidUTF8, overflow or missing EOF block export. A successfully
validated **failure** summary can be uploaded but never erases the original job
failure. Validation of this schema is not a universal privacy certification.

Private producer receipts have separate versioned, object-specific schemas: the
global legacy vocabulary is only an additional hygiene check. Case statuses,
totals, uniqueness, valid/complete flags and exact selector/case/run inventories
must agree before admission. Technical STOP and injected browser controls retain
their negative native outcomes and never count as passed business cases. Final
run and export verification both reread actual Git HEAD/dirty, not only source
bytes or Actions environment hashes; unobserved Git state blocks export.

The upload step requires a separately verified fixed boolean output, exact filename,
`if-no-files-found: error`, **retention-days:7**, and access for repository readers
under the repository's normal artifact permissions. This artifact policy is distinct
from local operational-file retention. GitHub job/platform logs have their own
retention settings, **not administered by this workflow**. Caches contain only
Maven repositories/tool archives/npm dependency bytes, keyed by OS/architecture,
Node/npm/JDK/Maven versions plus lock/wrapper/POM hashes; never results, target,
reports, private run evidence or a cached PASS. Restoring dependencies is not proof
of test execution, tool integrity or provenance.

## Español

### Uso y herramientas

El workflow define únicamente ejecución **manual `workflow_dispatch`**, runners
GitHub-hosted **Ubuntu24.04x64/Windows2025x64**, permisos `contents: read` y checkout
sin credenciales persistidas. No activa push/PR, despliegues, administración remota
ni protección de ramas. La UI de GitHub requiere el archivo en la rama default;
tenerlo localmente no acredita corrida remota ni bloqueo de merge.
Solo permanece activa una ejecución de este workflow por referencia: una solicitud
nueva cancela la anterior en la misma referencia. Los nombres de los grupos no
distinguen mayúsculas. La configuración mantiene la matriz de ambas plataformas
y sus comprobaciones.

Los dos comandos anteriores son compartidos local/CI. **`run` ejecuta** preparación,
tests y builds; no usarlo como supuesto parser. En GitHub la acción selecciona esa compilación con la versión exacta de metadatos `21.0.12+8.0.LTS`. Seleccionar Temurin21.0.12+8,
Node24.14.1/npm11.11.0 existentes por proceso. Preparación explícita: Mavenwrapper
3.9.16 verificado, `npm ci` del lock, imagenMySQL8.0.36 con digest existente sólo
Linux y portableGitleaks8.30.1 verificado sóloWindows. No installs globales, cambios
del host ni escaneo de historia; se reutiliza modo `worktree`052. Versiones ausentes
o distintas fallan sin actualizaciones silenciosas. Presupuestar10–20min de caché
fría más30–60min de capas habilitadas, techo90min por plataforma; no son tiempos
medidos ni autorización de retries. Cada intento requiere checkout/directorio fresco,
sin borrar/adoptar reservas activas. Cancelación abrupta no certifica cleanup.

### Criterios

La tabla anterior distingue requeridas y N/A por plataforma. DockerMySQL sóloLinux;
no H2fallback ni skips exitosos enWindows. Se consumen los comandos actuales048/054/052
y los testsNode completos, con archivos ejecutados de a uno y sin flags para levantar holds. Los holdsfrontend/browser/
MySQL-IT legacy siguen **BLOCKED y requeridos**; scannerLinux también permanece
BLOCKED por falta de productor052 portable aprobado. El consumidor unitario de frontend
comprueba ejecución, casos únicos, cobertura, build, privacidad y cierre, pero aún no
se validó con una ejecución nativa admitida. El productor comprueba la instalación
de dependencias antes de la ejecución; el adaptador no recalcula su hash al final.
Las comprobaciones de recibos de browser vinculan casos, navegador y cierre del
fixture, pero solo cuentan con pruebas sintéticas; falta validarlas con una ejecución
nativa admitida. El aviso de disponibilidad se asocia al proceso del que se leyó;
por sí solo no prueba que ese proceso sea dueño del puerto. Un cambio de fase no
admite manifests genéricos. Las capas
default conservan todos sus casos y thresholds81%; este archivo no corrige ni acepta
fallas anteriores. Cierre nativo incompleto detiene capas con recursos dependientes,
no oculta resultados estáticos independientes. No `continue-on-error`; matrix sin
fail-fast y agregado fallido ante FAILED/BLOCKED/INCOMPLETE/cancelación/cero/skips o
cobertura ausente/baja.

CheckstyleMaven3.6.0/engine10.26.1 sólo con perfil **`ci-lint`**: newlinefinal e imports
wildcard/redundantes/no usados, main y tests Java; sin suppressions ni autoformato.
Baseline visible y fallido, sin modificar app para verde. Frontend reutiliza
TypeScript, Prettier y build declarados. Los comandos estáticos mostrados no lanzan
suites; compilar/parsear no comprueba los casos funcionales del adaptador.

### Artefacto y límites

Sólo el JSON de nombre exacto anterior es candidato a upload: enums/metadatos,
contadores, estados/exit y hashes; no nombres de tests/usuarios/rutas ni rawXML,
logs, mensajes, source, headers/payloads/tokens/.env/traces. Captura **original** RAM
de ambosstreams con16MiB combinados/UTF8estricto/EOF antes de proyectar; nada de
sanear un prefijo y llamarlo completo. Códigos fijos/contadores en consola. Recibo
desconocido/no parseado, JSONduplicado, symlink, identidad/origen/run/fuente obsoleta,
overflow/truncación/EOF ausente bloquean exportación. Validar el schema no concede
privacidad universal ni PASS funcional. Un resumen seguro de fallo no elimina el
fallo original aunque upload sea exitoso.

Schemas privados versionados por objeto, separados del resumen exportable y del
vocabulario global legacy: conciliar estados/counters/identidades únicas/valid y
complete, selector/caso/run/inventario exactos. STOP y negativos browser conservan
su clasificación técnica, no casos de negocioPASS. Al final del run y en verify
se releen HEAD/dirty reales; errorGit/estado desconocido bloquean exportación,
no basta que coincidan bytes o hashes de variablesActions.

Retención del **artefactoJSON7días**, accesible a lectores del repositorio según
permisos deGitHub; distinta de archivosoperativoslocales. La retención de logs de
plataforma es independiente y no administrada aquí. Cachés sólo dependencias por
OS/arquitectura/versiones/lock/wrapper/POM, nunca target/reportes/resultados niPASS
reutilizable. No secretos de despliegue/repo ni tokenActions a procesosproducto.
