# Reproducible validation CI / CI de validación reproducible

## English

### Entry points and scope

The [validation workflow](../.github/workflows/validation.yml) runs on demand through `workflow_dispatch` on Ubuntu 24.04 and Windows Server 2025, both x64. It uses read-only repository access and checks out code without persisting credentials. The workflow must be on the default branch to appear in GitHub’s dispatch interface. A new run cancels an earlier run on the same reference. Group names are case-insensitive. Each platform has a 90-minute limit.

For an individual check, start with the [local validation guide](local-validation.md). The complete matrix and a prepared local checkout use the same two commands.

```text
node scripts/ci.mjs run
node scripts/ci.mjs verify
```

Select **Temurin 21.0.12+8**, **Node 24.14.1** and **npm 11.11.0** in the current process using `JAVA_HOME` and `PATH`. GitHub uses Adoptium’s build identifier `21.0.12+8.0.LTS`. The adapter checks these versions without changing global installations.

`run` prepares dependencies and executes the configured checks. It verifies the Maven 3.9.16 wrapper archives and installs the locked npm dependencies with `npm ci`. Linux uses the pinned MySQL 8.0.36 image. Both platforms verify Gitleaks 8.30.1, its configuration and license against pinned hashes. Windows uses the ZIP package and Linux uses the tar.gz package. The scan targets the working tree. For a separate review of Git history, see the [audit guide](local-secret-audit.md).

Use a fresh run directory. Each execution reserves `reports/ci055/<platform>` exclusively and records the source, platform and run identifiers in a private receipt. `verify` checks the export against those identifiers. After an interruption, check the owner and resources before reusing a workspace. Keep active reservations intact.

### Local browser and file checks

On each platform, set `JAVA_HOME` and use a dedicated test checkout. Preparation installs the locked frontend dependencies and replaces that checkout’s `frontend/node_modules`. Run the first two commands once per tool setup.

```text
node scripts/qa.mjs prepare --downloads
node scripts/ci.mjs scanner
node scripts/ci.mjs browser-audit
```

The last command runs nine Chromium scenarios with simulated API responses, two with the Java API and an in-memory H2 database, then scans the working tree and index. It checks the same sources throughout and verifies that the test servers closed. Exit code zero means all three checks passed on the current platform. The full matrix uses `run` and `verify` separately.

### Gates and platform differences

The matrix below lists the requirements for each platform. The adapter delegates application checks to `scripts/qa.mjs`. Its `browser-validation` phase includes the backend, privacy, frontend and Chromium checks. Business API tests use their own supervisor. The adapter checks each command against the current phase before starting it. All `scripts/*.test.mjs` files run serially to limit memory use.

| Layer | Linux | Windows | Required gate |
|---|---|---|---|
| Backend lint | required | required | `validate -Pci-lint`, no tests |
| FE typecheck/format/build | required | required | locked TypeScript `--noEmit`, existing Prettier `--check src`, Angular build |
| Node controls / backend default | required | required | actual nonzero inventory, zero failure/skip; default JaCoCo instruction/line/branch≥81% |
| Frontend unit, mock and H2 browser tests | required | required | Source phase, test inventory, coverage, browser identity and cleanup |
| MySQL integration, backend privacy, business API and browser | required | not applicable | Linux Docker, resource identity, lifecycle and reports |
| Secret scan | required | required | Pinned Gitleaks package for each x64 platform and verified rules |

The optional Maven profile `ci-lint` uses plugin 3.6.0 and Checkstyle 10.26.1 with `config/checkstyle/ci.xml`. It checks the final newline and rejects wildcard, redundant and unused imports in Java application and test sources, without suppressions or automatic edits. Run the static checks separately with JDK 21.

```text
# Static checks only; choose JDK21 for this process:
sh backend/mvnw -f backend/pom.xml validate -Pci-lint -Dmaven.test.skip=true -DskipTests
# Windows equivalent: backend\mvnw.cmd -f backend/pom.xml validate -Pci-lint -Dmaven.test.skip=true -DskipTests
node --check scripts/ci-validation.mjs
```

A required check counts only when it runs and meets its acceptance criteria. A command outside the active phase or a platform without the required scanner produces `BLOCKED`. The aggregate requires every mandatory layer, at least one test per test selection, zero skipped or cancelled tests, and the configured coverage thresholds. The workflow keeps both platform results with `fail-fast: false` and does not use `continue-on-error`.

Frontend receipts identify the run, unique cases, coverage, build, privacy and cleanup. The producer verifies dependencies before execution. Browser checks also identify the browser and the resources it released. A readiness message identifies its emitting process. Listener ownership requires a separate check. The adapter requires confirmed cleanup before starting the next dependent layer.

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

El [flujo de validación](../.github/workflows/validation.yml) se inicia manualmente desde GitHub mediante `workflow_dispatch`. Usa Ubuntu 24.04 y Windows Server 2025 en x64, con acceso de lectura al repositorio y sin conservar credenciales. GitHub muestra el botón de ejecución cuando el archivo existe en la rama predeterminada. Una ejecución nueva cancela la anterior para la misma referencia, sin distinguir mayúsculas. Cada plataforma dispone de 90 minutos.

Para una comprobación individual, consultá la [guía de validación local](local-validation.md). Para la matriz, seleccioná Temurin 21.0.12+8, Node 24.14.1 y npm 11.11.0 en `JAVA_HOME` y `PATH` del proceso. GitHub identifica esta distribución de Adoptium como `21.0.12+8.0.LTS`.

Desde la raíz del repositorio se pueden ejecutar los mismos comandos que utiliza el flujo.

```text
node scripts/ci.mjs run
node scripts/ci.mjs verify
```

`run` verifica los archivos del wrapper de Maven 3.9.16, instala las dependencias con `npm ci` y ejecuta los controles. Linux usa la imagen fijada de MySQL 8.0.36. Windows y Linux verifican el paquete, la configuración y la licencia de Gitleaks 8.30.1 antes de revisar el árbol de trabajo. La [auditoría del historial](local-secret-audit.md) se realiza por separado. Las herramientas se seleccionan para el proceso y mantienen la configuración global del equipo.

Cada ejecución reserva en exclusiva un directorio nuevo en `reports/ci055/<platform>`. El comando `verify` contrasta el resumen con los identificadores de la ejecución, la plataforma y el código fuente. Tras una interrupción, comprobá los recursos y su responsable antes de reutilizar el entorno. Conservá las reservas activas.

### Criterios de validación

Para validar el navegador y los archivos en cada plataforma, configurá `JAVA_HOME` y usá un entorno de pruebas exclusivo. La preparación reinstala las dependencias de `frontend/node_modules`. Ejecutá una vez `node scripts/qa.mjs prepare --downloads` y `node scripts/ci.mjs scanner`.

Luego ejecutá `node scripts/ci.mjs browser-audit`. El comando comprueba nueve recorridos de Chromium con respuestas simuladas y dos con la API Java y H2 en memoria. También verifica el cierre de los servidores y revisa los archivos de trabajo y el índice de Git. Devuelve cero cuando los tres controles pasan sobre las mismas fuentes en esa plataforma. La matriz completa tiene su propia verificación.

La tabla de requisitos distingue qué controles corresponden a cada plataforma. La fase `browser-validation` de `scripts/qa.mjs` incluye las pruebas del servidor, privacidad, interfaz y navegador. Las pruebas de negocio de la API usan su propio supervisor. Los archivos `scripts/*.test.mjs` se ejecutan de a uno para limitar el consumo de memoria.

El adaptador comprueba las condiciones de cada capa antes de iniciarla. Cuando la fase activa no admite un comando o la plataforma no dispone del escáner requerido, el estado es `BLOCKED`. Para aprobar la matriz deben completarse todos los controles obligatorios. Cada selección de pruebas debe ejecutar casos, sin omisiones ni cancelaciones. JaCoCo exige al menos un 81 % en instrucciones, líneas y ramas del backend principal. La matriz conserva ambos resultados con `fail-fast: false` y no usa `continue-on-error`.

El frontend comprueba las dependencias antes de iniciar las pruebas. Los informes identifican la ejecución, los casos únicos, la cobertura, la compilación, la privacidad y el cierre de recursos. Las pruebas de navegador también identifican el navegador y comprueban el cierre de sus recursos. El aviso de disponibilidad identifica al emisor. La titularidad del puerto exige una comprobación aparte. Las capas dependientes requieren un cierre confirmado.

El perfil opcional de Maven `ci-lint` usa el complemento 3.6.0 y Checkstyle 10.26.1. Comprueba el salto de línea final y los imports de la aplicación y las pruebas de Java sin aplicar correcciones automáticas. Los comandos estáticos de la sección en inglés se ejecutan con JDK 21. El frontend usa TypeScript, Prettier y la compilación de Angular.

### Resultados y privacidad

El único archivo que se puede publicar es `reports/ci055/<platform>/export/summary.json`. El resumen contiene estados, contadores, códigos de salida, cobertura e identificadores SHA-256. Los procesos reciben solo las variables de infraestructura autorizadas. Quedan fuera el token de Actions, los secretos del repositorio y las credenciales de despliegue.

La captura de salida y errores usa un máximo conjunto de 16 MiB en memoria, exige UTF-8 válido y comprueba el final de ambos canales. La consola solo muestra códigos definidos y contadores. El resumen excluye nombres de pruebas y cuentas, rutas, XML, logs, mensajes, código, cabeceras, datos enviados, tokens, archivos de entorno y material visual.

La verificación comprueba el esquema de cada informe, las identidades, los totales y la selección de casos. Los controles técnicos de parada o cancelación se contabilizan por separado. Se vuelve a consultar el estado real de Git al terminar y al verificar la exportación. Solo se admite información íntegra y vinculada a la misma ejecución. El resultado de una prueba es independiente de que su resumen pueda publicarse.

GitHub conserva el resumen durante siete días para quienes tienen permiso de lectura. La retención de registros de la plataforma y la de archivos operativos locales se administran por separado. Las cachés contienen solo dependencias y herramientas, identificadas por plataforma, arquitectura, versiones y hashes del proyecto.
