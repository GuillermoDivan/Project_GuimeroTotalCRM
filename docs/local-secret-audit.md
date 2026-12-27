# Local secret audit / Auditoría local de secretos

## English

The local audit uses **Gitleaks 8.30.1** (MIT), **Node 24.14.1** and a complete SHA-1 Git repository. It reads local files and Git objects offline. The scanner leaves credentials, application settings and Git history unchanged.

| Platform | Git | Cache under `reports/tool-cache/gitleaks/8.30.1/` |
| --- | --- | --- |
| Windows x64 | 2.56.0.windows.2 or 2.56.1.windows.2 | `windows-x64/` |
| Ubuntu 24.04 x64 | 2.43.0 | `linux-x64/` |

### Portable prerequisite

The CI preparation step downloads the [official release](https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1) for the host. For a manual installation, verify the archive before extraction. Keep the archive, executable and `LICENSE` in the platform cache. Save the [release configuration](https://raw.githubusercontent.com/gitleaks/gitleaks/v8.30.1/config/gitleaks.toml) as `official.toml`. Its SHA-256 is `e163e53b9e7e8a8511e77271e2b323ed057759542a6d988258afe3a1fa329caf`.

| File | SHA-256 |
| --- | --- |
| `gitleaks_8.30.1_windows_x64.zip` | `d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e` |
| `gitleaks.exe` | `17157e2ee8b76fc8b1d8bee607a250e34b8a8023c8bc81822d4b5ee4d78fcb7c` |
| `gitleaks_8.30.1_linux_x64.tar.gz` | `551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb` |
| `gitleaks` | `88f91962aa2f93ac6ab281d553b9e125f5197bbbce38f9f2437f7299c32e5509` |

Static checked-in configs preserve **222 upstream rules +3 JWT/SMTP rules**, without detection allowlists or baselines. `strict.toml` preserves path constraints; `stdin.toml` broadens four content-path constraints for filename-less stdin. The single path-only PKCS#12 rule is applied separately to original inventory paths in memory. Configs are never regenerated or extended from ambient configuration during audit. Hash mismatches prevent scanning.

### Commands (repository root)

```text
node --test scripts/secret-audit.test.mjs
node --test scripts/secret-audit-operation.test.mjs
node --test scripts/secret-audit-native.test.mjs
node scripts/secret-audit.mjs audit
node scripts/secret-audit.mjs worktree
node scripts/secret-audit.mjs history
```

`audit` combines worktree, index, targeted private configuration and all locally reachable history. `worktree` omits history, but includes staged/index bytes independently. `history` reads all locally reachable objects from local refs plus HEAD. Remote-tracking refs are local snapshots, not proof of current server content. Reflogs, unreachable objects, hidden remote refs and other clones are not audited.

Public worktree inventory includes **all tracked files, even ignored/generated ones**, plus untracked versionable files. Private configuration is a separate, limited diagnostic: `.env`/`.env.*` directly under root/backend/frontend and local/dev/prod properties or YAML directly under backend main resources. Other ignored files, generated dependencies/reports and assistant/host state are outside that private-targeted scope, not declared safe. Private presence alone does not prove public exposure.

Git objects are read with a direct binary-framed `cat-file --batch`, checking declared length, separator, type, count and SHA-1. Eligible blob and commit/tag text is scanned in memory; trees provide associations and path rules, without following links. Objects over the buffer bound are streamed for hash/framing verification without retaining a payload; their exact sizes, skipped types and FILE_TOO_LARGE reason remain accounted as incomplete, including trees whose associations cannot be reconstructed. No checkout, raw snapshot, extraction or raw temporary input file is created. Exact input bytes may reuse a verified engine result within one operation, while keeping source occurrences distinct.

### Results and privacy

The coordinator deliberately runs **one engine at a time**. A streaming `cat-file` may coexist with it under the same operation owner, cancellation/deadline and shared quotas. There is no parallel-engine speedup claim. Admission stops irreversibly on fatal transport, parser, redaction, quota or closure failure; known unsupported coverage remains incomplete. Reads are bounded before allocation and check file identity/length/EOF before and after. Initial source anchors are immutable: a later worktree read cannot replace their expected digest.

Transport bytes have a separate cumulative **256 MiB** budget; retained raw output is **16 MiB combined**, including closed results awaiting parsing. Coordinator memory has a conservative logical **256 MiB** quota covering buffers, inventories, parsed results, cache and serialization; this is not an OS/V8 RSS guarantee. All child processes, including ACL, version and Git controls, belong to the operation. Missing close or unfinished I/O remains uncertain; a late completion can release its own credit once without rewriting a sealed outcome. Cancellation waits at most five seconds jointly for owned closure observations, without claiming universal process reaping or interruptible filesystem I/O.

Cache hits require complete byte equality in RAM and a closed, fully validated engine result. Every occurrence is reprojected for its consumer, retaining duplicates and distinct source/object associations. Cache capacity may decline an optional entry, never a scan. Projected findings keep the same public schema. Receipt production rejects an oversized JSON document before stringification, and the consumer applies combined read/parse quotas rather than one memory budget per file. The namespace activation cutoff below also applies to the coordinator timer and signal bridge.

The operation tests distinguish mocks from owned Node controls. The native test is a finite synthetic corpus and four-source integration exercise, not an audit of project secrets. It uses no raw temporary input or Git commits. `node scripts/secret-audit-native.test.mjs --preflight` only checks the fixed asset hashes/sizes and source binding, without engine or version calls. Run each test command explicitly; do not retry a failed native campaign merely to improve timing.

- **0**: no unresolved findings within the completed declared scope; not a universal guarantee.
- **1**: findings require review; detection is not proof of a live credential or exposure.
- **2**: incomplete coverage, guard/transport/tool error, cancellation, timeout or unstable source. This takes precedence over findings.

Console output contains fixed codes, counts and an operation UUID. Git ignores local reports. Each operation uses a private directory protected by Windows access controls or Linux owner and mode checks (`0700` for directories, `0600` for files). JSON records rule IDs, checked numeric fields, object IDs, per-run opaque HMAC IDs and fixed classifications. Keys stay in memory. Reports omit raw paths, references, values, personal data, snippets, commit messages and engine output.

For schema-2 runs, **only canonical `terminal.json` is authoritative**. `evidence.json` and `summary.json` remain explicitly nonterminal/INCOMPLETE; `findings.json` retains projected findings, possibly only a scope prefix. `findingsPersisted` means confirmed publication of that array, not complete scanning. The reusable `readReceiptOutcome(run, mode, purpose = 'real')` export in `scripts/secret-audit-core.mjs` requires schema2, the expected operation/mode, COMMITTED state, all three dependency hashes, coherent issues/counts/results/stability and **no `pending.json` marker**. It returns only a safe outcome projection, or RECEIPT_REJECTED. Default real consumption rejects `syntheticFixture:true`; explicit `purpose:'fixture'` accepts only labelled synthetic runs, never evidence of a real audit. Missing/FAILED terminal, summary alone and staging `.tmp` files have no authority. Historical schema1 remains historical, without conversion. Hashes bind receipt bytes, not authenticity, a signature or proof of a real execution; the reader does not implement CI or change acceptance gates.

**Single activation point:** successful namespace removal of `pending.json`. Cancellation/budget is observed after snapshot/tool checks, receipt writes and marker-path resolution, immediately **before** requesting this unlink. New issues during preparation prevent activation. There are no cancel/budget checks or receipt rewrites after successful activation: return exit/result is frozen to the committed terminal, including unresolved/incomplete outcomes. A signal or budget expiry during/after unlink is beyond that observation cutoff and does not revoke it, even if storage subsequently prevents writes. Unlink failure returns2; the still-present marker gates any prepared candidate, with bounded best-effort FAILED recovery that never clears findings. `durationMs` in receipts is a preparation snapshot, not a hard wall-clock deadline through unlink/return. No fsync, power-loss durability, multi-file transaction or cancellation of blocked filesystem I/O is promised. Crash before activation leaves a pending set; crash after namespace activation may leave a consumable outcome without a process return; storage loss or ambiguous OS state is not certified. The reader repeats terminal/marker checks once to detect ordinary concurrent replacement, not to lock storage against external modification.

### Content checks

The audit checks each complete input before sending UTF-8 windows of up to **96,000 bytes** to Gitleaks. Adjacent windows overlap by at least **8,192 bytes**. The audit keeps repeated detections in the overlap. Matches spanning more than the overlap may require separate review. For recognized Base64 and percent-encoded runs, it checks the original text and one decoded layer, including SHA-512 integrity values.

For PNG and WebM, the scanner inspects embedded text. Visual review covered the PNG contact sheets and a sample of 28 frames spread across the demo video. `scripts/secret-audit-media.mjs` binds that review to exact file bytes by SHA-256. A changed file needs a new review and still undergoes text scanning. This method does not perform OCR, audio transcription, archive extraction or recursive decoding. Unsupported inputs keep the result incomplete.

The operation allows **16 MiB** per object, **256 MiB** of total content, **30 seconds** per query, **120 seconds** per engine call and **600 seconds** overall. The scanner checks reported byte counts on every call. Runtime privacy checks run separately.

Do not paste credentials or report source material into terminals, tickets or public artifacts. Review potential public exposure separately from private configuration. Rotation/revocation, history rewriting and remote administration are separate operations, never automatic consequences of this command.

## Español

La auditoría utiliza **Gitleaks 8.30.1** (MIT), **Node 24.14.1** y un repositorio Git SHA-1 completo. En Windows x64 admite Git **2.56.0.windows.2** y **2.56.1.windows.2**. En Ubuntu 24.04 x64 utiliza Git **2.43.0**. La auditoría se ejecuta sin conexión y conserva las credenciales, la configuración de la aplicación y el historial de Git.

La preparación de CI descarga la distribución oficial. Para instalarla a mano, verificá las sumas SHA-256 de la tabla anterior y conservá el paquete, el ejecutable, `LICENSE` y la configuración oficial `official.toml` en la carpeta de la plataforma.

Las configs estáticas conservan **222 reglas oficiales +3 JWT/SMTP**, sin allowlist ni baseline. La variante stdin amplía cuatro restricciones de path de contenido; la regla sólo-path PKCS#12 se contrasta aparte sobre nombres originales sólo en RAM.

El coordinador ejecuta deliberadamente **un engine por vez**. Puede coexistir un `cat-file` streaming bajo el mismo owner, cancelación, deadline y cuotas; no se promete aceleración por motores paralelos. Fallo fatal de transporte/parser/redacción/cuota/cierre detiene irreversiblemente la admisión. Las limitaciones de cobertura siguen INCOMPLETE. Las lecturas acotadas verifican identidad/tamaño/EOF antes y después; los anchors iniciales son inmutables y una lectura posterior del worktree no reemplaza el digest esperado.

Además del contenido lógico por fuente, transporte tiene **256 MiB acumulados**, raw retenido **16 MiB combinados** —también resultados cerrados sin parsear— y memoria lógica del coordinador **256 MiB** para buffers/inventarios/resultados/cache/serialización. No garantiza RSS de OS/V8. ACL/VERSION/Git pertenecen al mismo owner. Cierre o I/O no observado conserva incertidumbre y crédito; una terminación tardía libera una vez sin reescribir el resultado sellado. La observación secundaria de cierres es conjunta, hasta cinco segundos; no promete reap universal ni interrupción de I/O de archivos.

Cache exige igualdad exacta de bytes en RAM y resultado completo/cerrado/validado; reproyecta todas las ocurrencias por consumidor sin perder duplicados/procedencias. Falta de espacio puede omitir insertar cache, nunca omitir scan. El schema público de findings se conserva. Productor rechaza JSON sobredimensionado antes de stringify; lector limita memoria combinada de bytes/decodes/objetos/relecturas. El corte de activación descrito abajo también rige timer y señales del owner.

Los tests de operación separan mocks de hijos Node propios; el test nativo es corpus sintético e integración de cuatro fuentes, no auditoría de secretos del proyecto. No crea inputs raw temporales ni commits Git. `node scripts/secret-audit-native.test.mjs --preflight` sólo contrasta hashes/tamaños de assets fijos y binding de fuente, sin ENGINE ni VERSION. Ejecutar explícitamente los tres comandos de tests de arriba; no repetir campañas fallidas para mejorar tiempos.

Desde la raíz, ejecutar los mismos comandos de la sección inglesa:

- `audit`: worktree público, índice, configuración privada acotada e historia local alcanzable.
- `worktree`: árbol/índice/configuración privada, sin historia.
- `history`: todos los objetos localmente alcanzables desde refs locales y HEAD, sin afirmar cobertura del servidor.

El árbol público incluye tracked aunque esté ignorado/generado y untracked versionable. La fuente privada es independiente y acotada a `.env*` directamente en raíz/backend/frontend y properties/YAML local/dev/prod directamente en recursos main backend. Otros ignorados, dependencias/generados/reports y estado asistente/host quedan fuera de ese diagnóstico privado específico, no declarados seguros. Presencia en configuración privada no implica exposición pública.

`cat-file --batch` directo verifica framing binario, longitud, separador, tipo, conteos y SHA-1. Texto elegible de blobs/commit/tag pasa por memoria; árboles aportan asociaciones/reglas de path sin seguir destinos. Objetos sobre el límite de buffer se verifican por streaming sin retener payload: tamaño exacto, tipo omitido y FILE_TOO_LARGE permanecen contabilizados como incompletos, también en árboles cuyas asociaciones no pueden reconstruirse. No checkout, snapshot raw, extracción ni temporal raw de input. La reutilización de bytes idénticos mantiene ocurrencias distintas y no constituye correlación de secretos.

**Exit0** significa sin hallazgos pendientes dentro del alcance completado; **exit1**, revisión de detecciones; **exit2**, INCOMPLETE, error, cancelación, timeout o fuente inestable. Exit2 prevalece y nunca se presenta como limpio. Detección no demuestra credencial vigente, fixture ni filtración.

La consola muestra códigos fijos, conteos y un identificador por ejecución. Git ignora los informes locales. Cada ejecución usa un directorio privado protegido por permisos de Windows o por controles de propietario y modo en Linux (`0700` para directorios y `0600` para archivos). El informe conserva los identificadores de reglas, conteos y referencias opacas de cada ejecución. Las claves permanecen en memoria y los datos originales quedan fuera del informe.

En schema2, **sólo `terminal.json` canónico es autoritativo**. `evidence.json`/`summary.json` permanecen no terminales/INCOMPLETE; findings conserva hallazgos proyectados, quizá sólo un prefijo del scope. `findingsPersisted` confirma publicación del array, no scan completo. El export reutilizable `readReceiptOutcome(run, mode, purpose = 'real')` de `scripts/secret-audit-core.mjs` exige schema2, operación/modo esperados, COMMITTED, tres hashes coincidentes, coherencia de issues/conteos/resultado/estabilidad y **ausencia de `pending.json`**. Devuelve sólo proyección segura del resultado o RECEIPT_REJECTED. Consumo real por defecto rechaza `syntheticFixture:true`; `purpose:'fixture'` acepta exclusivamente runs sintéticos etiquetados, nunca evidencia de audit real. Terminal ausente/FAILED, summary aislado y staging `.tmp` no son autoridad. Schema1 histórico permanece histórico sin conversión. Los hashes ligan bytes, no autenticidad/firma ni prueba de ejecución real; el lector no implementa CI ni modifica gates de aceptación.

**Punto único de activación:** retirada exitosa de `pending.json` del namespace. Se observa cancelación/presupuesto tras snapshot/herramienta, escrituras y resolución del marcador, inmediatamente **antes** de solicitar unlink. Issues nuevos durante preparación impiden activar. Tras activación exitosa no hay checks cancel/budget ni reescrituras: exit/result retornados quedan ligados al terminal comprometido, incluso unresolved/incomplete. Señal o expiración durante/después de unlink quedan fuera de ese corte de observación y no lo revocan, aunque el storage impida luego escribir. Fallo de unlink retorna2; el marcador aún presente bloquea cualquier candidato preparado, con recovery FAILED best-effort acotado sin borrar hallazgos. `durationMs` del recibo es snapshot de preparación, no deadline duro de reloj hasta unlink/retorno. No se promete fsync, durabilidad ante pérdida de energía, transacción multiarchivo ni interrupción de I/O bloqueado. Crash antes de activar deja pending; después de activar el namespace puede dejar un resultado consumible sin retorno del proceso; pérdida de storage/estado ambiguo del OS no quedan certificados. El lector repite una vez terminal/marcador para detectar reemplazo concurrente ordinario, no bloquear modificaciones externas.

### Revisión del contenido

La auditoría comprueba la entrada completa y envía a Gitleaks segmentos UTF-8 de hasta **96.000 bytes**. Dos segmentos contiguos comparten al menos **8.192 bytes**. Se conservan las detecciones repetidas en esa zona. Las coincidencias que atraviesan un corte y superan el solapamiento pueden requerir revisión adicional. Para las secuencias reconocidas en Base64 o con codificación porcentual se revisan el texto original y una capa decodificada, incluidos los valores de integridad SHA-512.

Para PNG y WebM, el detector revisa el texto incrustado. La revisión visual abarcó las hojas de contacto de las imágenes y una muestra de 28 fotogramas distribuidos a lo largo del video. Queda vinculada al contenido exacto mediante SHA-256 en `scripts/secret-audit-media.mjs`. Si el archivo cambia, requiere otra revisión visual y se vuelve a analizar su texto. Este método deja fuera el reconocimiento óptico de caracteres, la transcripción de audio, la extracción de archivos comprimidos y la decodificación recursiva. Las entradas sin cobertura mantienen el resultado incompleto.

La operación admite **16 MiB** por objeto y **256 MiB** de contenido total. Los plazos son **30 segundos** por consulta, **120 segundos** por llamada a Gitleaks y **600 segundos** en total. Se comprueba la cantidad de bytes procesados en cada llamada. La privacidad durante el uso de la aplicación se verifica por separado.

No copiar valores a consola, tickets o artefactos públicos. Revisar exposición pública potencial separadamente de configuración privada. Rotación/revocación, rewrite de historia y administración remota son operaciones diferentes, nunca remedios automáticos del comando.
