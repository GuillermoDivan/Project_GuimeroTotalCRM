# Local secret audit / Auditoría local de secretos

## English

The local Node runner uses **Gitleaks 8.30.1, Windows x64, MIT**. It reads project files and locally reachable Git objects without fetching or changing Git, credentials or application settings. Requires **Node 24.14.1**, **Git 2.56.0.windows.2** and SHA-1 object repositories. It does not install global tools, change PATH, contact credential providers or remediate findings.

### Portable prerequisite

Use the official release `https://github.com/gitleaks/gitleaks/releases/tag/v8.30.1`. Verify `gitleaks_8.30.1_windows_x64.zip` before extraction against the official checksums and SHA-256:

`d29144deff3a68aa93ced33dddf84b7fdc26070add4aa0f4513094c8332afc4e`

The runner's project-local cache is `reports/tool-cache/gitleaks/8.30.1/windows-x64/`. Provision the verified ZIP, its `gitleaks.exe` and `LICENSE`, and the release's `config/gitleaks.toml` as `official.toml`. No automatic acquisition occurs during audit. The executable digest is `17157e2ee8b76fc8b1d8bee607a250e34b8a8023c8bc81822d4b5ee4d78fcb7c`; the official config digest is `e163e53b9e7e8a8511e77271e2b323ed057759542a6d988258afe3a1fa329caf`. Preserve the MIT notice supplied with the tool.

Static checked-in configs preserve **222 upstream rules +3 JWT/SMTP rules**, without detection allowlists or baselines. `strict.toml` preserves path constraints; `stdin.toml` broadens four content-path constraints for filename-less stdin. The single path-only PKCS#12 rule is applied separately to original inventory paths in memory. Configs are never regenerated or extended from ambient configuration during audit. Hash mismatches prevent scanning.

### Commands (repository root)

```text
node --test scripts/secret-audit.test.mjs
node scripts/secret-audit.mjs audit
node scripts/secret-audit.mjs worktree
node scripts/secret-audit.mjs history
```

`audit` combines worktree, index, targeted private configuration and all locally reachable history. `worktree` omits history, but includes staged/index bytes independently. `history` reads all locally reachable objects from local refs plus HEAD. Remote-tracking refs are local snapshots, not proof of current server content. Reflogs, unreachable objects, hidden remote refs and other clones are not audited.

Public worktree inventory includes **all tracked files, even ignored/generated ones**, plus untracked versionable files. Private configuration is a separate, limited diagnostic: `.env`/`.env.*` directly under root/backend/frontend and local/dev/prod properties or YAML directly under backend main resources. Other ignored files, generated dependencies/reports and assistant/host state are outside that private-targeted scope, not declared safe. Private presence alone does not prove public exposure.

Git objects are read with a direct binary-framed `cat-file --batch`, checking declared length, separator, type, count and SHA-1. Eligible blob and commit/tag text is scanned in memory; trees provide associations and path rules, without following links. Objects over the buffer bound are streamed for hash/framing verification without retaining a payload; their exact sizes, skipped types and FILE_TOO_LARGE reason remain accounted as incomplete, including trees whose associations cannot be reconstructed. No checkout, raw snapshot, extraction or raw temporary input file is created. Exact input bytes may reuse a verified engine result within one operation, while keeping source occurrences distinct.

### Results and privacy

- **0**: no unresolved findings within the completed declared scope; not a universal guarantee.
- **1**: findings require review; detection is not proof of a live credential or exposure.
- **2**: incomplete coverage, guard/transport/tool error, cancellation, timeout or unstable source. This takes precedence over findings.

Console output contains fixed codes, counts and an operation UUID. Reports are local and ignored, in a separately ACL-protected operation directory. JSON contains only projected safe fields: rule IDs, validated numeric data/object IDs, operation-scoped opaque HMAC IDs and fixed classifications/reasons. No raw paths/refs, values, snippets, commit messages, personal metadata, engine output, stacks or free-form error strings are persisted. HMAC keys stay in memory. Secret/material fingerprints remain `null` when redaction prevents exact reconstruction; opaque detection IDs do not correlate secrets.

For schema-2 runs, **only canonical `terminal.json` is authoritative**. `evidence.json` and `summary.json` remain explicitly nonterminal/INCOMPLETE; `findings.json` retains projected findings, possibly only a scope prefix. `findingsPersisted` means confirmed publication of that array, not complete scanning. The reusable `readReceiptOutcome(run, mode, purpose = 'real')` export in `scripts/secret-audit-core.mjs` requires schema2, the expected operation/mode, COMMITTED state, all three dependency hashes, coherent issues/counts/results/stability and **no `pending.json` marker**. It returns only a safe outcome projection, or RECEIPT_REJECTED. Default real consumption rejects `syntheticFixture:true`; explicit `purpose:'fixture'` accepts only labelled synthetic runs, never evidence of a real audit. Missing/FAILED terminal, summary alone and staging `.tmp` files have no authority. Historical schema1 remains historical, without conversion. Hashes bind receipt bytes, not authenticity, a signature or proof of a real execution; the reader does not implement CI or change acceptance gates.

**Single activation point:** successful namespace removal of `pending.json`. Cancellation/budget is observed after snapshot/tool checks, receipt writes and marker-path resolution, immediately **before** requesting this unlink. New issues during preparation prevent activation. There are no cancel/budget checks or receipt rewrites after successful activation: return exit/result is frozen to the committed terminal, including unresolved/incomplete outcomes. A signal or budget expiry during/after unlink is beyond that observation cutoff and does not revoke it, even if storage subsequently prevents writes. Unlink failure returns2; the still-present marker gates any prepared candidate, with bounded best-effort FAILED recovery that never clears findings. `durationMs` in receipts is a preparation snapshot, not a hard wall-clock deadline through unlink/return. No fsync, power-loss durability, multi-file transaction or cancellation of blocked filesystem I/O is promised. Crash before activation leaves a pending set; crash after namespace activation may leave a consumable outcome without a process return; storage loss or ambiguous OS state is not certified. The reader repeats terminal/marker checks once to detect ordinary concurrent replacement, not to lock storage against external modification.

Recognized archive/binary candidates (bounded signatures/control-byte checks), invalid UTF-8, recognized potential encoded runs and any input over **96,000 bytes** are rejected before scanner stdin and reported incomplete. Recognition is not universal: absence of a recognized signature/pattern does not prove text-only or unencoded content. Archive traversal and recursive decoding are disabled; silent engine skips are also checked against input byte counts, not semantic completeness. Object buffers are capped at **16 MiB**, total content at **256 MiB**, query reads at **30 seconds**, engine calls at **120 seconds**, and the operation at **600 seconds**. Exceeding size limits, or a time-budget expiry observed before the activation cutoff described above, never produces a clean result. Unverified snapshot stability after a timeout is not evidence of an observed mutation. SQL/logging, authentication, mail, body and trace runtime privacy are not certified by this audit.

Do not paste credentials or report source material into terminals, tickets or public artifacts. Review potential public exposure separately from private configuration. Rotation/revocation, history rewriting and remote administration are separate operations, never automatic consequences of this command.

## Español

El runner local Node utiliza **Gitleaks 8.30.1 Windows x64, MIT**, con **Node 24.14.1**, **Git 2.56.0.windows.2** y repositorios Git SHA-1. No instala herramientas globales, modifica PATH/Git/credenciales/configuración de aplicación, hace fetch ni contacta proveedores. Preparar el portable oficial y conservar su licencia en la caché local indicada arriba; verificar ZIP, ejecutable y configuración con los digests fijados. El audit no descarga ni regenera configs.

Las configs estáticas conservan **222 reglas oficiales +3 JWT/SMTP**, sin allowlist ni baseline. La variante stdin amplía cuatro restricciones de path de contenido; la regla sólo-path PKCS#12 se contrasta aparte sobre nombres originales sólo en RAM.

Desde la raíz, ejecutar los mismos comandos de la sección inglesa:

- `audit`: worktree público, índice, configuración privada acotada e historia local alcanzable.
- `worktree`: árbol/índice/configuración privada, sin historia.
- `history`: todos los objetos localmente alcanzables desde refs locales y HEAD, sin afirmar cobertura del servidor.

El árbol público incluye tracked aunque esté ignorado/generado y untracked versionable. La fuente privada es independiente y acotada a `.env*` directamente en raíz/backend/frontend y properties/YAML local/dev/prod directamente en recursos main backend. Otros ignorados, dependencias/generados/reports y estado asistente/host quedan fuera de ese diagnóstico privado específico, no declarados seguros. Presencia en configuración privada no implica exposición pública.

`cat-file --batch` directo verifica framing binario, longitud, separador, tipo, conteos y SHA-1. Texto elegible de blobs/commit/tag pasa por memoria; árboles aportan asociaciones/reglas de path sin seguir destinos. Objetos sobre el límite de buffer se verifican por streaming sin retener payload: tamaño exacto, tipo omitido y FILE_TOO_LARGE permanecen contabilizados como incompletos, también en árboles cuyas asociaciones no pueden reconstruirse. No checkout, snapshot raw, extracción ni temporal raw de input. La reutilización de bytes idénticos mantiene ocurrencias distintas y no constituye correlación de secretos.

**Exit0** significa sin hallazgos pendientes dentro del alcance completado; **exit1**, revisión de detecciones; **exit2**, INCOMPLETE, error, cancelación, timeout o fuente inestable. Exit2 prevalece y nunca se presenta como limpio. Detección no demuestra credencial vigente, fixture ni filtración.

La consola sólo muestra códigos fijos, conteos y UUID. Reports locales ignorados se reservan con ACL privada propia y proyección de campos seguros. No se guardan/imprimen valores, paths/refs raw, snippets, mensajes de commit, datos personales, capturas engine, stacks ni errores libres. IDs HMAC son opacos y por operación; la llave queda en RAM. Fingerprints de secreto/material permanecen `null` si no pueden reconstruirse exactamente con redacción. No confundir ID de detección con identidad del secreto.

En schema2, **sólo `terminal.json` canónico es autoritativo**. `evidence.json`/`summary.json` permanecen no terminales/INCOMPLETE; findings conserva hallazgos proyectados, quizá sólo un prefijo del scope. `findingsPersisted` confirma publicación del array, no scan completo. El export reutilizable `readReceiptOutcome(run, mode, purpose = 'real')` de `scripts/secret-audit-core.mjs` exige schema2, operación/modo esperados, COMMITTED, tres hashes coincidentes, coherencia de issues/conteos/resultado/estabilidad y **ausencia de `pending.json`**. Devuelve sólo proyección segura del resultado o RECEIPT_REJECTED. Consumo real por defecto rechaza `syntheticFixture:true`; `purpose:'fixture'` acepta exclusivamente runs sintéticos etiquetados, nunca evidencia de audit real. Terminal ausente/FAILED, summary aislado y staging `.tmp` no son autoridad. Schema1 histórico permanece histórico sin conversión. Los hashes ligan bytes, no autenticidad/firma ni prueba de ejecución real; el lector no implementa CI ni modifica gates de aceptación.

**Punto único de activación:** retirada exitosa de `pending.json` del namespace. Se observa cancelación/presupuesto tras snapshot/herramienta, escrituras y resolución del marcador, inmediatamente **antes** de solicitar unlink. Issues nuevos durante preparación impiden activar. Tras activación exitosa no hay checks cancel/budget ni reescrituras: exit/result retornados quedan ligados al terminal comprometido, incluso unresolved/incomplete. Señal o expiración durante/después de unlink quedan fuera de ese corte de observación y no lo revocan, aunque el storage impida luego escribir. Fallo de unlink retorna2; el marcador aún presente bloquea cualquier candidato preparado, con recovery FAILED best-effort acotado sin borrar hallazgos. `durationMs` del recibo es snapshot de preparación, no deadline duro de reloj hasta unlink/retorno. No se promete fsync, durabilidad ante pérdida de energía, transacción multiarchivo ni interrupción de I/O bloqueado. Crash antes de activar deja pending; después de activar el namespace puede dejar un resultado consumible sin retorno del proceso; pérdida de storage/estado ambiguo del OS no quedan certificados. El lector repite una vez terminal/marcador para detectar reemplazo concurrente ordinario, no bloquear modificaciones externas.

Se bloquean antes de stdin candidatos binarios/comprimidos reconocidos por firmas/controles acotados, UTF-8 inválido, runs codificados reconocidos e inputs mayores de **96.000 bytes**; se reporta cobertura incompleta, no exclusión posterior. Reconocimiento no universal: ausencia de firma/patrón no demuestra texto puro ni falta de codificación. Archives/decode están desactivados y el contador engine se contrasta con bytes enviados, no con completitud semántica. Límites: objetos **16 MiB**, contenido total **256 MiB**, lecturas de consulta **30 s**, engine **120 s**, operación **600 s**. Superar límites de tamaño o detectar un presupuesto temporal agotado antes del corte de activación descrito arriba impide un resultado limpio. Estabilidad no comprobada tras timeout no prueba mutación observada. El audit no certifica privacidad runtime auth/mail/body/logging/SQL/traces.

No copiar valores a consola, tickets o artefactos públicos. Revisar exposición pública potencial separadamente de configuración privada. Rotación/revocación, rewrite de historia y administración remota son operaciones diferentes, nunca remedios automáticos del comando.
