# Local validation / Validación local

## English

### Choosing a local check

From the repository root, use `prepare --downloads` to prepare Maven, `preflight` to verify Java, Maven, Node and npm, and `backend` for the default H2 and process tests. Use `snapshot` to identify the source files. Privacy and business checks have separate entry points.

```text
node scripts/qa.mjs privacy-backend --java-home "<existing JDK21>"
node scripts/qa.mjs privacy-frontend
node scripts/qa.mjs business-api --java-home "<existing JDK21>"
```

The backend privacy and business checks use their own Docker resources. Use `--docker-api 1.44` with `privacy-backend` only when that version matches the local daemon. The frontend privacy command accepts no additional arguments.

The general runner uses the `backend-default` phase defined in `scripts/qa-process-ownership.mjs`. The command reference below distinguishes active commands from selectors for other phases. Each invocation checks its phase before reserving resources. The phase is set in source and cannot be overridden by a flag or environment variable. A process ID or a list of descendants alone never grants control of a process.

The launcher uses the same locale for native character checks and process creation. Arguments, paths and executable names must round-trip through the detected UTF-8 or Windows-1252 encoding. A test with at least 65,497 classpath characters exercises this transport separately from the Unicode input check.

The production factory registers PREPARED before creation, captures the direct ChildProcess/Process immediately, and installs exit/close/error listeners before fallible reader/hook setup. An opaque private-registry capability, not caller fields or a public native token, authorizes an awaited write through the original control FD. Node opens wx+ and captures bigint dev/ino with FD stat; Java retains its CREATE_NEW FileChannel. Neither reopens the path to write or unlinks an unproved pathname. INIT carries run/resource/nonce, STOP is a complete appended frame, receivers retain their read FD before bootstrap, BOUND/CLOSED carry only identities/controlHash. Cancellation before BOUND prevents bootstrap; CLOSED requires actual close, not just STOP acceptance. The protocol is private run infrastructure, not an export-safe artifact or a guarantee against arbitrary hostile code of the same OS user.

Global clocks/inventory are diagnostic only: before/query/after and monotonic duration are recorded separately from birth resolution. They never authorize writes/signals or certify universal absence. Cleanup checks the registered roots' exit/stream close/ACKs, contexts/pools, listener probes and a separate owned-ID Docker check, reporting INCOMPLETE if expected evidence is missing. There are no process signal fallbacks. The retained file may remain as internal housekeeping; this does not mean a process remains alive or that private artifacts are export-safe.

```text
node scripts/qa.mjs pure-java-compile --java-home "<existing JDK21>"
node scripts/qa.mjs pure-java-test --java-home "<existing JDK21>"
```

These bounded wrapper commands select JDK21 and own settings/cache/tmp without launching apps/DB. Compile uses test-compile with skipTests: build success is not a test PASS. Test uses only QaProcessCloseTest (10), QaJavaArgumentsTest (2), QaReportGateTest (5), and the two runtime/hold-only QaBoundaryTest methods (2): 19 helpers, no native ProcessBuilder, Spring bootstrap or Testcontainers. Runtime/dotenv validation is separate from the immutable fixture guard; empty JUnit finalization is effect-free. Neither command verifies the default 81% coverage gate.

### Business API batches

The dedicated business supervisor offers `node scripts/qa.mjs business-api-first --java-home "<JDK21>"` for BA01–BA10 and `business-api-rest` for the remaining ten cases. Each command performs its own native controls and uses an isolated reservation. Its aggregate identifies the selected batch; the complete `business-api` command remains the full selection.

### Controlled native safety only

```text
node scripts/qa.mjs native-safety --java-home "<existing JDK21>"
```

This separately scoped command runs the fixed19 gate, builds the complete fixture classpath without dotenv and launches only a no-business Node receiver in qa.mjs and QaDirectShutdown's fixed Java dummy. The command accepts only the built-in executables, main classes and arguments. The private creation registry, FD/channel, parsers and captured root events are the production functions, not fake native substitutes. The finite matrix covers BOUND/STOP/CLOSED/exit/stream close, pre-BOUND/partial/invalid controls, file replacement/sentinel, exit-before-request, forged descriptors, wrong receiver, actual startup/setup/disposed-FD failure and Java's own ProcessBuilder factory. Negative cases intentionally retain INCOMPLETE closure evidence; a passed negative criterion is not a cleanup PASS for that actor. Dummies self-bound their runtime; uncertainty reports the actual captured own PID, never a discovery-based kill.

JDK 21 receives the complete options and classpath in a private `@argument-file`. Generated files use short names to keep Windows command lines within platform limits. The test reports classpath length and hashes without publishing arguments. `pure-java-diagnose` retains private diagnostic data separately from test results.

The Java receiver checks the physical checkout against the loaded test class and matches the final CLOSED message to the initial BOUND message. The native controls record their source and lifecycle counters under `reports/native-safety/`. They leave host permissions, system settings and Docker unchanged.

### Prerequisites

Target matrix: **Windows 11 x64/PowerShell 5.1 and Linux x64**. Select existing **Node24.14.1/npm11.11.0**, **full JDK major exactly21**, Maven Wrapper **3.9.16**. Manifest and lock root agree; dependencies are not upgraded. Select a JDK with `--java-home "path with spaces"` or process JAVA_HOME. No JDK/global npm/OS installer or host PATH/JAVA_HOME change is performed. Other OS/architectures are not claimed supported.

MySQL IT needs an accessible **local Linux Docker daemon**, Testcontainers/Ryuk and `mysql:8.0.36`. Ports are dynamically mapped: an unrelated3306 service is not used or stopped. Chromium requires OS shared libraries already supplied in your own Linux runner image; the commands never use `install --with-deps` or a system package manager. Network/caches are needed for MavenCentral/npm/Playwright browser distributions and Docker images. Offline without prepared caches is not promised.

### Commands (repository root, identical on both platforms)

```text
node --test scripts/qa-runtime.test.mjs scripts/qa-corrections.test.mjs
node scripts/qa.mjs prepare --downloads --java-home "<existing JDK21>"
node scripts/qa.mjs preflight --java-home "<existing JDK21>"
node scripts/qa.mjs backend --java-home "<existing JDK21>"
node scripts/qa.mjs snapshot
```

The following selectors describe additional phases of the general runner. Check the source phase before using them. The active `backend-default` phase accepts only the general commands above and `privacy-backend`.

```text
node scripts/qa.mjs mysql-it --java-home "<existing JDK21>"
node scripts/qa.mjs frontend
node scripts/qa.mjs e2e-mock
node scripts/qa.mjs e2e-h2 --java-home "<existing JDK21>"
node scripts/qa.mjs all --java-home "<existing JDK21>"
node scripts/qa.mjs docker-probe --java-home "<existing JDK21>"
node scripts/qa.mjs tooling-tests --java-home "<existing JDK21>"
```

`prepare --downloads` is **explicit Maven-only preparation** in this phase, not acceptance: acquire/verify independent Maven ZIP and tar.gz bytes against pinned official SHA512/SHA256 and acquire the wrapper distribution into an own cache. Frontend dependencies and Chromium belong to the frontend and browser phases. Maven builds can acquire project dependencies. All tool caches are local under `reports/tool-cache/`. `preflight` probes Java/Maven/Node/npm without downloads: missing preparation fails with instructions, never installs silently. It does not probe browser or Docker in this phase.

Unix bounded preparation/helper commands run `sh <checkout>/backend/mvnw` (mode100644 works without hidden chmod); Windows uses the guarded wrapper command adapter. Long Maven validation launches JDK21 directly with a complete classworlds @argfile from the receipted/tree-verified Maven distribution, retaining settings/profiles/options; wrapper bootstrap and archive SHA checks are unchanged. The Angular server is a direct Node root in qa.mjs retaining the installed Architect BuilderRun; STOP awaits run.stop(), subscription disposal and listener closure, with timeout reported UNCONFIRMED, not a PID fallback. Spaces remain supported; Windows cmd expansion characters `%`, `!`, `^`, quotes/newlines are rejected. No free Maven/Spring/skip/shell flags. The checkout is exclusively reserved; do not validate concurrently in one source tree.

`docker-probe` compiles the test-only client probe and checks Docker-java without starting a database. It is not IT acceptance. If **actual Docker-java compatibility fails**, report/inspect the cause before a new attempt with process-only `--docker-api 1.44` (or the measured compatible API). This is recorded, not a default/global context change/H2 fallback.

`tooling-tests` runs only the fixed Java boundary/report/owned-process-close tests. It does **not** replace default `verify`, MySQL acceptance or the 81% coverage gate. Full-layer commands and their thresholds are unchanged.

The separate frontend preparation creates a schema2 frontend receipt: unchanged lock, required installed package versions, an installed-file digest, locked Chromium revision and the exact executable path/hash. Preflight rejects stale dependencies or binary bytes without auto-installing. The probe and both Playwright projects use that explicit executable, not a different default headless variant. Reprepare explicitly if the receipt is obsolete. Only npm-generated `.bin` shims and known generated `.cache`/`.vite` content are omitted from the installation digest; tools use guarded installed JS CLIs directly.

### Layers and gates

| Command | Actual scope | Exclusions |
|---|---|---|
| backend | One clean verify: Surefire units/MVC/H2 and six-JVM process acceptance, IPv6/restart/ephemeral refresh. Java21 guard before DB; JaCoCo INSTRUCTION/LINE/BRANCH >=0.81. | No Docker/IT/browser. |
| mysql-it | One combined clean verify -Pmysql-it: default once, Failsafe integration-test/verify once for exact inherited3+7 IT. Current XML identities/counts required,0errors/failures/skips/duplicates/reruns; owned MySQL8.0.36 metadata/mapped port. | Not fast IT-only or browser business acceptance. |
| frontend | One Vitest coverage run (statements/branches/lines >=81%), current local Angular build. Functions informative only. | No backend/browser/deployment. |
| e2e-mock |9Chromium UI cases, mocked API, own Angular. | No real backend/DB/auth persistence. |
| e2e-h2 |2realHTTP rate-limit cases: CORS/Retry-After/cooldown/remount/manual resend/no automaticHTTP. Own server21/H2/no-opmail. | Not browser MySQL registration/CRUD acceptance. |
| all | Sequential combined default+IT → frontendcoverage/build →9mock →2H2. No duplicated default/unit runs or automatic retry. | No implicit preparation/remote CI/deployment. |

IT uses `jacoco-it.exec`/`site/jacoco-it`, independent of default `jacoco.exec`/`site/jacoco`, the **only** scope of the original81% check. No new coverage exclusions. Direct Windows `backend: .\mvnw.cmd clean verify -Pmysql-it` or Linux `sh ./mvnw clean verify -Pmysql-it` also runs the lifecycle inventory guard; use the runner for isolated environment/cache, cleanup and safe evidence. Direct Maven reports/logs are not sanitized exports.

### Isolation, readiness, cleanup and private evidence

Children get an infrastructure allowlist, not all parent variables. External DB/SMTP/SPRING config/profiles/JVM/Maven/Node/DEBUG inputs are discarded without printing values; selected JDK/Node are prepended only to child PATH. Own Maven settings/cache prevent accidental user overrides. **spring-dotenv4.0.0 does not implement enabled**: its jar is absent only from Surefire/Failsafe and fixture classpaths, with a guard before bootstrap. Product development still uses dotenv normally. A pre-bean boundary rejects unowned datasource/schema/profiles before DataSource/JPA; MySQL URL derives from the actual owned container. Mail is mock/no-op; the existing SMTP transport test owns its ephemeral loopback socket. Both USER creation paths, confirmation, roles/ownership and non-persistent refresh remain unchanged.

4200 (mock/real) and8080 (real) must be free on loopback aliases. No server reuse, kill-by-port/name or Docker prune. Readiness is own process startup plusHTTP, with run/PID/JVM/profile/DB handshake for H2. Product API remains localhost8080/api. Each attempt reserves `reports/test-runs/<UTC-UUID>/`: manifest/source digests, versions, counters, safe test identities, results/exit and ownership/cleanup. `snapshot` includes uncommitted source changes; HEAD alone is not the snapshot. Missing/zero/skipped/stale reports fail; subsequent layers are NO EJECUTADO, unrequested layers NO SOLICITADO. Inspect failure before manual new run; original exit and cleanup failures stay separate.

Evidence excludes passwords/JWT/refresh/email/HTTP bodies. Browser/Vitest titles are hashes; statuses/timings and failure matcher/source lines are retained, not messages/DOM/network. Traces/screenshots/videos/HTML reporters are disabled. MavenXML/TXT and Playwright error-context are transient tool intermediates: safe summaries replace them and the runner removes raw directories before retaining the run. Abrupt host/tool kill can leave intermediates: treat as unvalidated private residue, not safe evidence. Do not export arbitrary target/cache/log/build output as sanitized reports. Runtime outputs/caches are ignored.

Ctrl+C, SIGINT and SIGTERM request cancellation before another layer starts. Cooperative JVM shutdown requires the captured own stop-file binding; missing binding denies the write. There is no forced termination fallback. Process birth observations are diagnostic, not an atomic native ownership guarantee or proof of tree absence. Retained residues mean INCOMPLETE, never ordered pool closure inferred from a dead PID. SIGKILL/power loss cannot guarantee finally. Inspect a surviving reservation by its run/PID before administering it; never remove another live reservation or shared cache. Residues require ID-scoped diagnosis/cleanup, not prune/global Java kills. Actual Windows results do not certify Linux.

Cleanup reports separate `processAbsence`, `inventoryComplete` and `orderedPoolClose`; Angular has no Spring pools (`NOT_APPLICABLE`). Contexts are registered before refresh and close markers bind to run/PID/context after completed close. MySQL resource IDs are observed at creation, before JDBC metadata/READY; pools→container-stop order is checked separately. Missing lifecycle evidence is INCOMPLETO, not inferred from a dead PID. Cancellation remains admitted through final report writes; accepted cancellation produces130/CANCELLED. Reporting failures cannot skip handler/reservation release or hide the original exit, and failed/denied writes are not automatically retried.

Optional owned cancellation smoke: `node scripts/qa-cancel-smoke.mjs --java-home "<existing JDK21>"`. It cancels a real H2 fixture through its run-specific stop file and checks exit130/cleanup plus survival of a separate process sentinel. It does not certify console Ctrl+C or MySQL cancellation. `snapshot` inventories public Git files including uncommitted tooling (no IDE/private/generated state); it is metadata, not suite execution.

For a local Linux run, provide an own linux/amd64 image/container with JDK21, Node24.14.1/npm11.11.0, sh, ps (procps), curl/wget, tar, SHA256 tools, optional unzip and locked Chromium libraries. Use a path with spaces and the same snapshot file digests; do not copy Windows target/node_modules/browser caches. Provide local Docker CLI/socket and verify routing to daemon-mapped ports. Any required TESTCONTAINERS_HOST_OVERRIDE/TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE is process-only and recorded. Keep Ryuk enabled; no privileged DinD/host installation. Missing prerequisites mean failed/incomplete, not passed suites.

Docker selections must be exact local-machine npipe, a physically resolved local Unix socket or loopback TCP URI. CLI and Docker-java receive the same endpoint and daemon identity; MySQL host/mapped port/schema/container ownership is checked **before JDBC**. Ambient Testcontainers host/socket overrides are discarded. Select validated Linux routing explicitly with `--docker-host-alias host.docker.internal` (or the actual local gateway) and, when needed, `--docker-socket /var/run/docker.sock`. An override in the daemon's host-side namespace must match the bind mount of the own runner (default ID hostname, label `crm.qa.runner=CRM-048`); it is not checked by blindly treating that host-side path as a file in the runner. No remote aliases or arbitrary private hosts are accepted, no global Docker context is changed.

---

## Español

### Elegir una comprobación local

Desde la raíz, `prepare --downloads` prepara Maven, `preflight` comprueba Java, Maven, Node y npm, y `backend` ejecuta las pruebas principales con H2 y procesos propios. Usá `snapshot` para identificar los archivos de la ejecución. Las pruebas de privacidad y de operaciones de negocio tienen comandos específicos.

```text
node scripts/qa.mjs privacy-backend --java-home "<JDK21 existente>"
node scripts/qa.mjs privacy-frontend
node scripts/qa.mjs business-api --java-home "<JDK21 existente>"
```

Las comprobaciones de privacidad del backend y de operaciones de negocio usan recursos propios de Docker. Si la versión de la API del servidor local lo requiere, se puede añadir `--docker-api 1.44` a `privacy-backend`. El comando `privacy-frontend` se ejecuta sin parámetros adicionales.

La fase general `backend-default`, definida en `scripts/qa-process-ownership.mjs`, admite `prepare`, `preflight`, `backend`, `snapshot` y `privacy-backend`. El catálogo también describe las demás fases. El ejecutor comprueba la fase antes de reservar recursos y no permite cambiarla mediante argumentos o variables de entorno. Un PID o una lista de descendientes por sí solos no autorizan el control de procesos.

La comprobación de caracteres y el inicio de procesos comparten configuración regional. Argumentos, rutas y nombres de ejecutables deben conservarse al codificar y decodificar con UTF-8 o Windows-1252. La prueba de longitud de classpath utiliza al menos 65.497 caracteres y se ejecuta por separado de la comprobación Unicode.

La factory registra PREPARED antes de crear, captura el ChildProcess/Process directo al retornar y conecta exit/close/error antes de readers/hooks que puedan fallar. La puerta final acepta únicamente la capacidad opaca de su registro privado, no un descriptor con handle/token/boolean inventados. Node crea wx+, captura bigint dev/ino desde el FD y completa/await stat/write/sync; Java conserva el FileChannel CREATE_NEW. Se escribe siempre por el canal retenido, sin reapertura ni unlink de pathname no probado. INIT liga run/recurso/nonce; STOP es frame completo añadido; el receptor retiene FD antes de bootstrap. BOUND/CLOSED publican identidad/controlHash, nunca nonce. Cancelación pre-BOUND impide bootstrap; CLOSED requiere cierre real, no solo petición. El canal es infraestructura interna privada, no exportación saneada ni garantía contra código arbitrario malicioso del mismo usuario SO.

Clock/inventario global quedan diagnósticos: before/consulta/after y duración monotónica separados de resolución de nacimiento. No autorizan writes/señales ni ausencia universal. Cleanup exige exit/stream close/ACK de raíces registradas, contextos/pools, listeners y comprobación separada de IDs Docker propios; evidencia faltante queda INCOMPLETO. Sin fallback de señales. Controlfiles retenidos son housekeeping interno, no prueba de procesos vivos ni de privacidad/exportabilidad.

`pure-java-compile` usa test-compile/skipTests y no declara PASS de tests. `pure-java-test` usa selector fijo de 19 helpers: 10 QaProcessCloseTest, 2 QaJavaArgumentsTest, 5 QaReportGateTest y 2 métodos runtime/hold de QaBoundaryTest. Sin ProcessBuilder nativo, bootstrap Spring ni Testcontainers. Runtime21/dotenv se separa del guard inmutable de fixtures; finalizar una sesión JUnit vacía no abre efectos. Ninguno verifica default ni cobertura81%. Ambos usan wrapper/JDK21 seleccionados y settings/cache/tmp propios, no cambios globales.

### Tandas de API de negocio

El supervisor de negocio ofrece `node scripts/qa.mjs business-api-first --java-home "<JDK21>"` para BA01–BA10 y `business-api-rest` para los diez casos restantes. Cada comando ejecuta sus controles nativos y usa una reserva aislada. El agregado identifica la tanda seleccionada; `business-api` conserva la selección completa.

### Seguridad nativa controlada, sin negocio

`node scripts/qa.mjs native-safety --java-home "<JDK21 existente>"` tiene alcance separado: exige los19 helpers actuales, genera classpath completo sin dotenv y lanza sólo receptor Node de qa.mjs y main dummy fija QaDirectShutdown. Solo admite ejecutables, clases y argumentos definidos en el código. Usa factories/FD/canales/parsers/eventos de creación reales. Matriz finita: BOUND/STOP/CLOSED/exit/stream, pre-BOUND/partial/frame inválido, sustitución/sentinel, raíz salida, forgeries, receiver A/B, startup/setup/FD dispuesto y factory ProcessBuilder propia. Negativos conservan closure INCOMPLETO: criterio negativo PASS no significa cleanup PASS de ese actor. Dummies acotan su propia duración; incertidumbre informa PID propio capturado, nunca un kill por descubrimiento.

El JDK 21 recibe las opciones y el classpath completos en un archivo privado de argumentos. Los archivos generados usan nombres cortos para respetar el límite de Windows. La prueba informa la longitud del classpath y sus hashes sin exponer argumentos. `pure-java-diagnose` conserva los diagnósticos privados por separado.

El receptor Java contrasta la ruta física del proyecto con el origen de la clase de prueba y verifica que el mensaje CLOSED corresponda al primer BOUND. Los controles registran el origen y el ciclo de vida en `reports/native-safety/`. Conservan los permisos y la configuración del equipo sin iniciar Docker.

### Requisitos y comandos

Matriz objetivo: **Windows 11 x64/PowerShell 5.1 y Linux x64**, Node **24.14.1**, npm **11.11.0**, JDK completo con **major exactamente 21**, wrapper **Maven 3.9.16**. Los comandos anteriores son iguales en ambos SO y desde la raíz. `--java-home "ruta con espacios"` o JAVA_HOME de proceso seleccionan un JDK existente; no se instala ni cambia configuración global del host. MySQL IT necesita Docker Linux **local**, Testcontainers/Ryuk e imagen 8.0.36: puertos efímeros independientes del servicio ajeno en 3306. Chromium requiere librerías de SO previamente provistas en una imagen runner propia; no hay instalación automática de paquetes SO, JDK ni npm global.

**prepare --downloads** declara descargas sólo Maven en esta fase: ZIP/tar.gz con hashes oficiales independientes y wrapper/caché propios. Las dependencias de frontend y Chromium corresponden a sus fases específicas. Las cachés viven bajo `reports/tool-cache/`, sin configuración host; Maven puede adquirir dependencias del proyecto. Red/cachés son prerrequisitos, no una promesa offline. `preflight` consulta Java/Maven/Node/npm sin descargar y falla con instrucciones si falta preparación; no consulta browser ni Docker en esta fase.

Preparación/helpers acotados conservan **sh mvnw** en Unix y adaptador cmd guardado en Windows. Maven largo usa JDK21 directo/classworlds @argfile completo de la distribución receipted/tree-verificada, conservando settings/perfiles/opciones/bootstrap/SHA del wrapper. Angular servidor usa Node directo/qa.mjs con Architect BuilderRun retenido: STOP espera run.stop(), dispone subscriptions y verifica listener; timeout queda UNCONFIRMED, sin señal PID. CLI JS instaladas, sin npx descargador ni cambios de node_modules. Espacios admitidos y metacaracteres cmd rechazados; sin flags libres/skip, un run por checkout. `docker-probe` sigue siendo sonda sin DB; overrides API sólo proceso medidos, no default/H2 fallback ni cambio host.

`tooling-tests` ejecuta únicamente los tests Java técnicos fijados de boundary/report/close. No sustituye default `verify`, MySQL ni el gate81%. La preparación genera receipt frontend schema2 con lock, versiones, digest de archivos instalados y revisión/ruta/hash del Chromium exacto. Preflight rechaza un receipt obsoleto sin instalar automáticamente; sonda y ambos proyectos Playwright usan el ejecutable explícito medido, no otra variante headless por default. `.bin` de npm y caches generadas conocidas `.cache`/`.vite` no forman parte del digest; el runner ejecuta CLI JS propias con guardas físicas.

### Capas existentes

- **backend**: default unidades/MVC/H2 y seis JVM con IPv6/reinicio/refresh efímero, sin Docker/IT/browser. Guarda Java 21 antes de DB; JaCoCo 81% INSTRUCTION/LINE/BRANCH.
- **mysql-it**: una invocación combinada, default una vez y Failsafe 10 IT (3+7) una vez. La guarda de clase/método/reportes actuales rechaza ausencia/cero/skips/duplicados/reruns/errores; observa MySQL 8.0.36 propio. No es solo IT rápido ni negocio browser MySQL. Exec/report IT separados no inflan default 81%; sin exclusiones de cobertura nuevas.
- **frontend**: un Vitest con cobertura 81% statements/branches/lines y build Angular local; functions informativo, sin nuevo umbral ni despliegue.
- **e2e-mock**: 9 casos UI/API simulada, Angular propio; no DB/auth real.
- **e2e-h2**: 2 casos HTTP reales de CORS/cooldown/remount/reenvío manual/cero HTTP automático, servidor 21/H2/mail no-op; no CRUD/registro browser MySQL.
- **all**: secuencial default+IT → frontend cobertura/build → 9 mock → 2 H2, sin duplicar default/unitarios, retries, preparación implícita, CI remota o despliegue.

Maven directo conserva la guarda IT en verify; usar el runner para aislamiento/evidencia/cleanup. XML/logs crudos no son exportación segura. La guarda pre-beans exige URL/DB/perfil/schema create-drop propios antes de JPA. El environment por allowlist descarta variables DB/SMTP/SPRING/config/profiles/JVM/Maven/Node/DEBUG sin imprimir valores. spring-dotenv 4.0.0 **no consulta enabled**: el jar queda fuera solo del classpath de tests/fixtures, con guarda temprana; el producto conserva dotenv. Mail mock/no-op y SMTP loopback efímero propios; altas USER con confirmación, roles/ownership y refresh no persistente intactos.

### Readiness, evidencia y limpieza

Puertos browser 4200/8080 exclusivos en loopback; sin reuse, kill por puerto/nombre o prune. Readiness mediante señal propia más HTTP e identidad run/PID/JVM 21/perfil/DB H2; la API sigue localhost:8080/api. Cada intento tiene `reports/test-runs/<UTC-UUID>/` privado/ignorado: manifiesto SHA-256/versiones/capas/exit/counters/identidades/cleanup. **snapshot** incluye ediciones sin commit. Ausencia/cero/skips/reporte viejo no es PASS; los fallos detienen siguientes capas (NO EJECUTADAS), otras quedan NO SOLICITADAS. Conservar causa/exit original y fallos cleanup antes de un nuevo intento manual.

Sin passwords/JWT/refresh/emails/cuerpos HTTP en evidencia. Títulos browser/Vitest por hash; estado/duración/matcher/línea de fuente, sin mensajes/DOM/red. Sin trazas/capturas/videos/HTML. XML/TXT/error-context son intermediarios transitorios reemplazados por resumen allowlist y eliminados antes de retener; un hard kill puede dejarlos, requieren revisión y no entrega como evidencia segura. No subir cachés/target/logs/bundles arbitrarios.

Ctrl+C, SIGINT y SIGTERM solicitan cancelar antes de iniciar otra capa. El cierre cooperativo JVM requiere binding del stop-file propio capturado; si falta, se deniega la escritura. No existe fallback de terminación forzada. Las observaciones PID+nacimiento son diagnósticas, no garantía atómica de ownership nativo ni prueba de ausencia del árbol. Los residuos retenidos quedan INCOMPLETOS, sin inferir cierre ordenado por un PID muerto; SIGKILL/corte host no garantizan finally. Una reserva persistente se inspecciona por run/PID: no borrar reservas ajenas activas o cachés compartidas ni usar kills Java globales/prune. Linux debe ejecutar los mismos digests en un runner propio Linux x64, con espacios/JDK/Node/browser/librerías/socket/routing; no copiar artefactos Windows, desactivar Ryuk ni instalar en el host. Overrides Testcontainers necesarios solo de proceso y registrados. SO/capas no ejecutados quedan incompletos, nunca PASS heredado.

Cleanup separa `processAbsence`, `inventoryComplete` y `orderedPoolClose`; Angular no tiene pools Spring (NOT_APPLICABLE). Los contextos se registran antes de refresh, y markers de cierre completado ligan run/PID/contexto. Recursos MySQL observados al crearse, antes de metadata/READY; orden pools→stop contrastado por separado. Evidencia ausente queda INCOMPLETO. Cancelación admitida incluso durante escritura final produce130/CANCELLED; fallo de reporte no omite liberar handlers/reserva ni sustituye el exit original. No hay retries automáticos de escrituras fallidas/denegadas.

Endpoint Docker exacto npipe de máquina local, socket Unix físico o TCP loopback; CLI/Java reciben mismo endpoint e identidad. Host/puerto/schema/ID MySQL se ligan antes de JDBC. Overrides Testcontainers externos descartados: seleccionar routing Linux propio explícito con `--docker-host-alias host.docker.internal` o gateway local real y, si corresponde, `--docker-socket /var/run/docker.sock`. Un socket host-side distinto se admite solo por bind mount del runner propio (hostname ID y label `crm.qa.runner=CRM-048`), no por adoptar un path de otro namespace ni un recurso ajeno. Sin aliases remotos/hosts privados arbitrarios ni cambios de contexto global.

Smoke opcional: `node scripts/qa-cancel-smoke.mjs --java-home "<JDK21 existente>"` cancela un fixture H2 real por su stop file propio y comprueba exit130/cleanup/centinela independiente intacto. No certifica Ctrl+C de consola ni cancelación MySQL. `snapshot` inventaría fuentes públicas Git, incluidas ediciones sin commit, sin IDE/estado privado/generados; es metadata, no ejecución de suites.
