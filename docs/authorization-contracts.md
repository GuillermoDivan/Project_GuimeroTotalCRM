# Contratos de autorización del backend

El contrato global actual está **explícitamente confirmado**: clientes, empresas y
tareas habilitados son recursos compartidos, sin ownership ni asignación obligatoria
al actor. Se conservan cuenta propia, restricciones ADMIN y estados vigentes en las
operaciones existentes. Responsable, asignado y filtro por responsable no son dueños
ni authorities. Este inventario no introduce aislamiento owned. Las pruebas H2 no
certifican comportamiento de MySQL.

## Convenciones y fuentes

Rutas de negocio con prefijo `/api`; métricas sin ese prefijo. A/B son dos cuentas
distintas con rol USER, no roles adicionales. Las respuestas suponen DTO válido,
ID existente, presupuesto de rate limiting disponible y actor enabled con correo
confirmado (o legacy null), salvo donde se indica otro estado.

Fuentes bajo `backend/src/main/java/com/Guimero/GestionTotal/`:

- **S**: `SecurityConfig.securityFilterChain`, `jwtDecoder`, `jwtAuthenticationConverter`.
  Protegido sin bearer: 401 `AUTHENTICATION_FAILED`; rol insuficiente: 403
  `ACCESS_DENIED`. El decoder valida firma/expiración; el converter comprueba tipo
  access, UUID, usuario DB enabled, confirmación distinta de false y versión
  `updatedAt`. El rol efectivo viene de DB, no del claim role.
- **U**: `Controllers/UserController`, `Services/UserService`,
  `Repositories/UserRepository`, `Mappers/UserMapper`.
- **CL/CO/T**: controllers, services y repositories `Client`, `Company`, `Task`.
  `getClient/getCompany/getTask` ocultan disabled a USER; `getAll/search` seleccionan
  `findByEnabledTrue/searchEnabled` para USER y `findAll/searchAll` para ADMIN.
  No predicado de actor/ownership en esas consultas. Clientes además ofrecen
  `findByResponsibleUserId[AndEnabledTrue]`.
- **C**: `ContactController`, `ContactService`, `ContactRepository`.
- **A**: `AuthController`, `AuthService`, `Security/JwtService`,
  `EmailVerificationService`, `Security/DatabaseUserDetailsService`.
- **E**: `Exceptions/GlobalExceptionHandler` y `ApiErrorResponse`.

En las tablas, «—» significa **sin guarda adicional en esa capa**, no evidencia
de permiso universal. «Existente» identifica assertions en fuente; no afirma una
ejecución reciente. «Nuevo» identifica regresiones añadidas; resultados, tiempos y
hashes se concilian en evidencia de ejecución separada, no se deducen del inventario.
Cada resultado citado queda ligado a su fuente y selector. Las notas históricas no
recertifican otras fuentes; la validación actual del complemento se detalla abajo.

Tests bajo `backend/src/test/java/com/Guimero/GestionTotal/`:

| Clave | Fuente y métodos concretos | Alcance / límite |
|---|---|---|
| N-account | `AuthorizationContractIntegrationTest#ownAccountAllowedButForeignGetAndPutDeniedWithoutDatabaseChanges` | Nuevo: A→B y B→A GET/PUT 403, GET propio 200, envelope y relectura de todos los campos/versiones DB |
| N-fields | `AuthorizationContractIntegrationTest#userAdministrativePayloadIgnoredByRealMapperAndPersistence` | Nuevo: ambos USER, PUT propio con role ADMIN/enabled false; mapper real preserva role/enabled/confirmación/password en DB |
| N-options | `AuthorizationContractIntegrationTest#userOptionsQueryIncludesOtherConfirmedUsersButExcludesPendingAndDisabled` | Nuevo: query real A/B, conjunto/total; search USER 403 |
| N-admin | `AuthorizationContractIntegrationTest#adminUserSearchIncludesPendingAndDisabledWithRealPagination` | Nuevo: list ADMIN incluye dos cuentas no coincidentes; search MATRIX las excluye, incluye pending/disabled; conjuntos/totales, páginas size 1, query parcial, no-match, blank y página fuera de rango. PASS en la ronda focal final indicada abajo, sin trasladar resultados previos |
| N-read | `AuthorizationContractIntegrationTest#clientsReadListSearchAndPaginationAreGlobalWithEnabledVisibility`, `#companiesReadListSearchAndPaginationAreGlobalWithEnabledVisibility`, `#tasksReadListSearchAndPaginationAreGlobalWithEnabledVisibility` | Nuevo: ANON list 401, A/B/ADMIN id ajeno, disabled; fixtures no coincidentes con relaciones que evitan MATRIX, expectativas list/search distintas, query parcial/no-match/blank/página vacía. **Tras el FAIL 429 y el aislamiento de username/email por método, la ronda QA del 2026-10-12 verificó sólo estos tres métodos: 3 PASS, exit 0, 68,491 s de proceso Maven, fuente histórica de 341 archivos / SHA256 `2e314124f62399e079a114f5a2881402e0059fc4391e828a8449faa609bd9bef`. No recertifica las lecturas en la fuente actual ni el resto de métodos** |
| N-filter | `AuthorizationContractIntegrationTest#responsibleUserFilterIsNotAnOwnershipGuard` | Nuevo: A/B/ADMIN solicitan responsable B, conjunto/total y disabled |
| N-task-hard | `AuthorizationContractIntegrationTest#taskHardDeleteThroughRealServiceProxyDeniesUsersAndPhysicallyDeletesForAdmin` | Nuevo: DELETE hard de tarea enabled asignada a B, bearer JWT real A/B/ADMIN; controller enlazado al proxy real de TaskService. USER 403 con envelope exacto y excepción de seguridad de método; tras cada rechazo, flush/clear y relectura de campos/versiones/FK de tareas, clientes, empresas y cuentas fixture. ADMIN 204 sin body y fila físicamente ausente; tarea testigo y padres intactos. **Ronda QA independiente del 2026-10-13: sólo este método, 1 PASS, exit 0, 49,493 s de proceso Maven, 2,204 s de testcase; fuente de 341 archivos / SHA256 `2dba0f0fc7571755cfc3f5961825970841679308f4e455348376a3428ec7b145` estable antes/después y en la copia. Revisión de arquitectura apta por inspección, sin blocker del delta; pendiente de evidencia focal satisfecha por QA y su check final**. No prueba de MySQL ni de todas las variantes de delete |
| N-auth | `AuthorizationContractIntegrationTest#unconfirmedAndDisabledPrincipalsCannotUseAccessOrLogin`, `#databaseRoleOverridesContradictorySignedRoleClaim`, `#genuinelyExpiredSignedAccessAndRefreshRejectedWithoutDatabaseChanges` | Nuevo: JWT firmado real, estados/claim contradictorio/expiración más allá del skew; el mismo refresh expirado lanza `ExpiredJwtException` en `JwtService.extractRefreshClaims` y devuelve HTTP 401, sin activar JTI por reflection; DB sin cambios en rechazos de estado/expiración. No prueba expiración de una entrada previamente activa |
| N-version | `AuthorizationContractIntegrationTest#persistedPasswordChangeVersionsAndRejectsOldAccessAndRefresh`, `#persistedRoleChangeVersionsAndRejectsOldAccessAndRefresh`, `#persistedEnabledChangeVersionsAndRejectsOldAccessAndRefresh` | Nuevo: PUT con bearer obtenido de login ADMIN real, flush/clear/relectura/versionado, rechazo de access/refresh antiguos; DB conserva mutación. Enabled puede rechazar por estado además de versión; no causa exclusiva atribuida |
| N-session | `AuthorizationContractIntegrationTest#realRefreshRotationReplayAndLogoutDoNotRevokeCurrentAccess` | Nuevo: login/rotación/replay/logout idempotente reales, refresh revocado y ambos access vigentes; DB sin cambios |
| N-legacy | `AuthorizationCompatibilityTest#legacyNullConfirmationAcceptedAndDatabaseRoleOverridesClaim`, `#explicitFalseConfirmationRejectedByConverter`, `#legacyNullOptionMappedWithoutChangingItsState` | Nuevo: converter/servicio con repository mock y mapper real; **no query DB ni inserción null** (columna NOT NULL) |
| M | `Controllers/ControllerMockMvcTest` | Existente: MockMvc con services mock; mappings/rol/envelope, no ownership/query DB real |
| B | `RateLimitIntegrationTest#bothCreationPathsRemainUserWithEmailConfirmationAndNoEscalation` | Existente: ambas altas, USER pending, email asignado, login previo prohibido y confirmación; no duplicado |
| V | `Services/EmailVerificationServiceTest#createAndSendPersistsHashedTokenAndSendsEmail`, `#verifyMarksAccountAndSecondConfirmationIsIdempotent`, `#verifyRejectsMissingAndExpiredTokens`, `#resendHonorsCooldownAndDoesNotRevealUnknownEmail`, `#resendReplacesExpiredCooldownToken` | Existente: servicios/mocks, destinatario/hash/replay/expiración/cooldown |
| L | `Services/AuthServiceTest#loginAuthenticatesAndIssuesTokensForEnabledUser`, `#loginRejectsDisabledOrUnknownUser`, `#refreshRotatesTokenAndRejectsReplay`, `#refreshRejectsMalformedAndStaleTokens`, `#refreshRejectsExpiredActiveEntryAndCurrentHelpersRequireAuthentication`, `#logoutRevokesKnownTokenAndIsIdempotentForInvalidToken` | Existente: claims/JWT mockeados; complementados, no presentados como JWT real |
| N-guards | `AuthorizationContractIntegrationTest#anonymousCrudAndUserAdministrativeWritesCannotChangeTheGraph` | ANON GET id/list/search/POST/PUT/DELETE soft/hard en los cuatro recursos: 401; A/B hard: 403, users POST/soft: 403. Relectura del grafo tras cada grupo/negativo ANON |
| N-missing | `AuthorizationContractIntegrationTest#missingAccountsRemainDistinctFromForbiddenAccountsAndAdminCanReadOthers` | GET/PUT ID ausente A/B/ADMIN: 404 frente al 403 ajeno existente; ADMIN lee A/B/pending/disabled; grafo intacto |
| N-write | `AuthorizationContractIntegrationTest#clientsGlobalWritesPreserveVisibilityAndAdminHardDelete`, `#companiesGlobalWritesPreserveVisibilityAndAdminHardDelete`, `#tasksGlobalWritesPreserveVisibilityAndAdminHardDelete` | POST A/B/ADMIN real, responsable/asignado B; otro USER actualiza y soft-delete. Campos/estado/FK persistidos; disabled PUT/soft A/B 404 y grafo intacto; ADMIN restaura y hard-delete físico. GET/PUT/soft ausente 404 por actor, hard ausente ADMIN 404 |
| N-delete | `AuthorizationContractIntegrationTest#deleteConflictsIncludeHiddenRelationsAndPreserveTheGraph`, `#adminUserSoftHardAndMissingDeleteUseRealPersistence` | 409 soft users/company con relaciones activas; 409 hard users/client/company incluso hijos ocultos, grafo intacto. Soft permite hijos ocultos, ADMIN soft/hard users y ausencia física/404 comprobados |
| N-contact | `AuthorizationContractIntegrationTest#contactIsPublicButAllAdministrativeReadsRequireAdmin` | POST ANON/A/B/ADMIN persiste; GET id/list/search ANON 401/A/B 403 y contactos intactos. ADMIN detalle/list/search/páginas/conjuntos/no-match/blank/ausente |
| N-refresh-input | `AuthorizationContractIntegrationTest#refreshRejectsWrongTypeMissingAndIneligibleAccountsWithoutChangingPersistence` | Refresh firmado de cuenta eliminada/pending/disabled o ID no registrado, access usado como refresh/malformed: 401; refresh como bearer: 401; body vacío refresh/logout: 400 con errors.refresh, logout malformed: 204. No todos los rechazos aíslan causa única |
| L-expiry/restart | `Services/AuthServiceTest#registeredRefreshExpiresAfterClockAdvanceEvenWhenParserStillAcceptsIt`, `#newServiceInstanceLosesRefreshRegistryButOriginalInstanceStillRotatesOnce`; `RateLimitProcessAcceptanceTest#restartLosesBucketsAndRefreshIdsAndExternalGroupsChangeWithoutRebuilding` | Existentes: reloj/claims mock y nueva instancia con dependencias compartidas, PASS en ronda focal final; el último crea/reinicia procesos Java/TCP/H2 propios, PASS en ejecución separada de reinicio real indicada abajo |

El complemento actual conserva las identidades y assertions anteriores, incluido
el negativo ANON hard. N-options añade páginas USER y N-read comprueba el ID del
payload en detalle. B ahora exige los dos destinatarios exactos, inyecta role/estado
en ambos payloads (ignorados), confirma/repite confirmación sin cambio de versión y
prueba login positivo por el alias `/auth/login/`. La prueba de métricas existente
añade detalle ANON 401/A/B 403/ADMIN 200 para una métrica realmente registrada y
404 ADMIN para nombre ausente; usa principales de Spring Test, no bearer DB.

### Validación final independiente — 2026-10-21

Dos ejecuciones distintas sobre la misma fuente congelada de 464 archivos,
SHA256 `731a08d553a312229e430975a7306bf7b6d59f5a4b3b2ba20a91657f712ebac1`,
estable en original y copia antes/después. La revisión estructural independiente
del complemento fue apta por inspección, sin defectos materiales; no es otro PASS.

| Ejecución / selector | Resultado y frontera |
|---|---|
| `qa049-final-71b9-focal`: `AuthorizationContractIntegrationTest,AuthorizationCompatibilityTest,ControllerMockMvcTest,UserServiceTest,ClientServiceTest,CompanyServiceTest,TaskServiceTest,AuthServiceTest,EmailVerificationServiceTest,SecurityConfigTest,JwtServiceTest,MapperTest,RateLimitIntegrationTest` | **122/122 PASS**, 13 clases/XML, Maven y adapter exit0, 93895 ms de proceso Maven. Incluye ANON hard, lecturas/páginas/writes/deletes, ambas altas, métricas y lifecycle, con el oráculo errors.refresh corregido. MockMvc/H2 y unitarios con mocks donde se indica, no todo HTTP/JPA |
| `qa049-final-71b9-restart`: `RateLimitProcessAcceptanceTest#restartLosesBucketsAndRefreshIdsAndExternalGroupsChangeWithoutRebuilding` | **1/1 PASS**, otro Maven exit0, 125660 ms; testcase112,594 s. Reinicio real/TCP loopback/H2 con seis JVM, no nueva instancia mock ni DB durable |

Se auditaron los 14 XML de ambas ejecuciones: identidades/selección exactas,
frescura, hashes y cero failures/errors/skips/flaky/reruns. No son una única suite
de 123 casos ni se suman a históricos. No se ejecutó full backend/verify/gate de
cobertura81, MySQL, browser o Linux para esta validación.

**Incidencia preservada del adapter de reinicio:** retornó exit1/INCOMPLETO al
contar 24 líneas de control duplicadas. La auditoría posterior de los mismos
artefactos, sin rerun ni reparación del adapter, corroboró seis tuplas únicas de
recurso con pares BOUND/CLOSED completos, seis JVM/contextos cerrados y cero PID
observados aún presentes. Se desconoce el origen de la duplicación de emisión.
Esto sostiene el cierre del alcance observado, no ausencia global de procesos;
no transforma el resultado del adapter en PASS. La ronda focal registró asimismo
tres contextos y sus tres cierres de pools.

**Historia, no estado actual:** la ronda developer anterior del 2026-10-21 tuvo
121 PASS/1 FAIL por exigir errors vacío ante body inválido; antes hubo un intento
fallido en compilación, sin tests. La corrección a errors.refresh no vacío sí fue
ejecutada y pasó en la ronda independiente final. Los resultados históricos de
las demás filas conservan fuente/selector propios y no se transfieren ni suman.
Esta actualización posterior cambia sólo metadata documental: el digest anterior
identifica la fuente ejecutada, no los bytes nuevos del documento. Los tests
permanecen intactos; no hay otra ejecución por esta actualización.

## Usuarios: cuenta propia frente a opciones globales

| Caso | Método / ruta | ANON | USER A / USER B | ADMIN | Security → controller → service → query/mapper | Evidencia fuente / gap |
|---|---|---|---|---|---|---|
| U-create | POST `/users` | 401 | 403 ambos | 201, crea USER enabled/pending | S → `create` ADMIN → U `createAdmitted` → mapper ignora role/estado, fija USER/true/false | B; M `userCreationRequiresAdminAuthentication` |
| U-read | GET `/users/{id}` | 401 | 200 propia / 403 ajena existente | 200 cualquier existente | S → — → U `getById`, email propio y actor enabled → `findById/findByEmail` | N-account/N-missing/N-guards |
| U-update | PUT `/users/{id}` | 401 | 200 propia / 403 ajena; role/enabled ignorados | 200 puede cambiar role/enabled/password | S → — → U `update` propio o ADMIN, actor enabled → uniqueness, mapper protegido, save | N-account/N-fields/N-version |
| U-list | GET `/users` | 401 | 200 opciones globales enabled + verified true/null | 200 todos | S → — → U `getAll` → query `findByEnabledTrue` explícita / `findAll` | N-options/N-admin/N-legacy; null DB gap, no modificar esquema |
| U-search | GET `/users/search?query=…` | 401 | 403 ambos | 200 global, blank vacío | S → ADMIN → U `search` → `searchAll`; rama interna USER no habilita HTTP | N-options/N-admin; M `userSearchAndDeleteAreForbiddenForRegularUsers` |
| U-soft | DELETE `/users/{id}?hardDelete=false` | 401 | 403 ambos | 204 o 409 por clientes/tareas activos | S → ADMIN → U `delete` → relations, enabled=false/save | N-guards/N-delete; `Services/UserServiceTest#deleteCoversSoftAndHardConflictBranches` discrimina ramas cliente/tarea con repos mocks |
| U-hard | DELETE `/users/{id}?hardDelete=true` | 401 | 403 ambos | 204 o 409 por relaciones incluidas ocultas | S → ADMIN → U `delete` → relations, delete | N-guards/N-delete; mismo unitario distingue cliente/tarea |

Cuenta inexistente: 404 `RESOURCE_NOT_FOUND` antes del control propio, a diferencia
de ajena existente (403). Es enumeración diferenciada del contrato actual, no una
promesa de ocultación uniforme. `Services/UserServiceTest#getByIdRestrictsNonAdminAndReturnsOwnUser`
la cubre con mocks; N-missing añade la combinación HTTP/JPA y preservación de datos.

## Clientes, empresas y tareas

Actor y recurso son estados distintos. USER no lee un recurso disabled por ID
(404 `RESOURCE_NOT_FOUND`), list o search; ADMIN lo incluye. ID ausente: 404 para
ambos. Enabled ajeno sí es visible. Empresas no tienen dueño/asignado en su modelo.

| Caso | Método / ruta | ANON | USER A / USER B | ADMIN | Security → controller → service → query | Evidencia fuente / gap |
|---|---|---|---|---|---|---|
| CL-create | POST `/clients` | 401 | 201 ambos | 201 | S → — → CL `create`, uniqueness/relaciones enabled → save; responsable no ligado al actor | N-write/N-guards; `ClientServiceTest#createResolvesEnabledRelations`, `#createRejectsDuplicateFieldsAndMissingRelations` (repos mocks) |
| CL-read | GET `/clients/{id}` | 401 | 200 global enabled / disabled 404 | 200 incluso disabled | S → — → CL `getClient` → `findById` + estado | N-read |
| CL-list | GET `/clients` | 401 | 200 global enabled | 200 todos | S → — → CL `getAll` → `findByEnabledTrue/findAll` | N-read |
| CL-filter | GET `/clients?responsibleUserId={A/B}` | 401 | 200 filtro solicitado incluso B, enabled | 200 filtro con disabled | S → — → CL `getByResponsibleUser` → query por ID/estado; no owner guard | N-filter |
| CL-search | GET `/clients/search?query=…` | 401 | 200 global enabled | 200 todos | S → — → CL `search` → `searchEnabled/searchAll`, blank vacío | N-read |
| CL-update | PUT `/clients/{id}` | 401 | 200 global enabled; disabled 404 | 200 incluso disabled | S → — → CL `getClient/update`, uniqueness/relaciones enabled → save | N-write/N-guards; `ClientServiceTest#updateUsesIdAwareUniquenessChecks` (repos mocks) |
| CL-soft | DELETE `/clients/{id}?hardDelete=false` | 401 | 204 enabled; disabled 404 | 204 | S → expresión permite soft → CL `getClient/delete` → enabled=false/save | N-write/N-guards; `ClientServiceTest#deleteSoftDisablesAndHardDeleteChecksTasks` |
| CL-hard | DELETE `/clients/{id}?hardDelete=true` | 401 | 403 ambos | 204 o 409 por tareas incluidas ocultas | S → ClientController ADMIN para hard → CL `delete` → relations/delete | N-write/N-guards/N-delete |
| CO-create | POST `/companies` | 401 | 201 ambos | 201 | S → — → CO `create`, uniqueness → save | N-write/N-guards; `CompanyServiceTest#createAndUpdateValidateUniqueFields`, `#createRejectsDuplicateEmailAndCuit` (repos mocks) |
| CO-read | GET `/companies/{id}` | 401 | 200 global enabled / disabled 404 | 200 incluso disabled | S → — → CO `getCompany` → `findById` + estado | N-read |
| CO-list | GET `/companies` | 401 | 200 global enabled | 200 todos | S → — → CO `getAll` → `findByEnabledTrue/findAll` | N-read |
| CO-search | GET `/companies/search?query=…` | 401 | 200 global enabled | 200 todos | S → — → CO `search` → `searchEnabled/searchAll`, blank vacío | N-read |
| CO-update | PUT `/companies/{id}` | 401 | 200 global enabled; disabled 404 | 200 incluso disabled | S → — → CO `getCompany/update`, uniqueness → save | N-write/N-guards; `CompanyServiceTest#createAndUpdateValidateUniqueFields` |
| CO-soft | DELETE `/companies/{id}?hardDelete=false` | 401 | 204 enabled o 409 clientes activos | 204 o 409 | S → expresión permite soft → CO `delete` → relations/enabled=false/save | N-write/N-guards/N-delete |
| CO-hard | DELETE `/companies/{id}?hardDelete=true` | 401 | 403 ambos | 204 o 409 por cualquier cliente | S → CompanyController ADMIN para hard → CO `delete` → relations/delete | N-write/N-guards/N-delete |
| T-create | POST `/tasks` | 401 | 201 ambos | 201 | S → — → T `create`, relaciones enabled/dueDate → save; asignado no ligado al actor | N-write/N-guards; `TaskServiceTest#createSetsPendingAndResolvesEnabledRelations`, `#createRejectsPastDuePendingTaskAndMissingRelations` (repos mocks) |
| T-read | GET `/tasks/{id}` | 401 | 200 global enabled / disabled 404 | 200 incluso disabled | S → — → T `getTask` → `findById` + estado | N-read |
| T-list | GET `/tasks` | 401 | 200 global enabled | 200 todos | S → — → T `getAll` → `findByEnabledTrue/findAll` | N-read |
| T-search | GET `/tasks/search?query=…` | 401 | 200 global enabled | 200 todos | S → — → T `search` → `searchEnabled/searchAll`, joins, blank vacío | N-read |
| T-update | PUT `/tasks/{id}` | 401 | 200 global enabled; disabled 404 | 200 incluso disabled | S → — → T `getTask/update`, relaciones enabled/dueDate → save | N-write/N-guards; `TaskServiceTest#updateValidatesStatusAndDueDate` |
| T-soft | DELETE `/tasks/{id}?hardDelete=false` | 401 | 204 enabled; disabled 404 | 204 | S → — → TaskService expresión permite soft, `getTask/delete` → enabled=false/save | N-write/N-guards |
| T-hard | DELETE `/tasks/{id}?hardDelete=true` | 401 | 403 ambos | 204 | S → **sin guarda controller** → **TaskService @PreAuthorize ADMIN para hard** → delete | N-task-hard y negativo ANON descrito abajo; N-write/N-guards añaden otros actores/ausente. M mockea ITaskService; unitario directo no aplica proxy |

N-task-hard usa MockMvc con filtros HTTP, decoder JWT, rol/estado/version DB y servicio
Spring reales; no servidor TCP ni instancia directa para probar `@PreAuthorize`.
Los bearer se emiten con `JwtService.issueTokens` sobre las cuentas persistidas;
no se prueba login en este caso. El único mock del contexto es correo. La fixture
tiene cinco cuentas, una empresa, un cliente y dos tareas; los snapshots proyectan
todos sus campos persistidos y las FK, no tablas ajenas ni ausencia de llamadas save.
La ejecución histórica de este caso corresponde a una copia congelada y un único
selector; por sí sola no recertifica otros métodos. La ronda focal final descrita
arriba volvió a ejecutar el caso y el resto de su selección. La actualización posterior de esta
metadata cambia el digest documental, sin modificar el test ejecutado ni constituir
otra ronda. No se suman resultados históricos para afirmar 19/106 PASS actuales.
`AuthorizationContractIntegrationTest#anonymousTaskHardDeleteDeniedWithoutDatabaseChanges`
añade el negativo ANON sin bearer para la misma variante hard: exige 401,
AUTHENTICATION_FAILED, las cuatro claves exactas del envelope, errors vacío y
mensaje «Autenticación requerida». Compara tras flush/clear y consultas reales
el grafo fixture (cuentas, empresa, cliente, tarea objetivo y testigo), incluidos
campos, timestamps y FK. Es fuente de prueba Spring/MockMvc+H2, no ejecución
inferida por este inventario; también pasó en la ronda focal final independiente.
No atribuye a ANON el 403 de autorización de método ni prueba login/MySQL/TCP.

Los seis warnings conocidos
de Mockito/JDK-agent/CDS fueron no fatales; no se alteraron filtros ni budgets.

Paginación compartida: índice base cero, tamaño default 10, máximo 1000; query
requerida en search, trim y blank vacío. `M#pageableUsesZeroBasedIndexAndCapsRequestedSize`
cubre cap/mapping; N-admin verifica conjuntos discriminantes y totalElements en DB.
La primera ronda reforzada de N-read recibió 429 antes de completar las assertions.
Se añadió un sufijo de identidad por método a username/email, sin modificar
solicitudes, assertions, presupuestos ni consultas. La ronda QA histórica del
2026-10-12 completó los tres métodos corregidos en la fuente `2e314…` identificada
arriba; ese resultado histórico no certifica las lecturas en fuentes posteriores.
La fuente final `731a08…` cuenta con la ejecución independiente propia descrita
arriba. Esta actualización documental no añade otra ronda ni traslada éxitos.
Ninguno certifica todos los campos/joins/parámetros/sorts posibles. El presupuesto
de búsqueda por usuario sigue activo y se comparte por identidad autenticada, no
por UUID de fixture ni peer; no se modifica para validar estas lecturas.
`AuthenticatedRateLimitFilter` usa `authentication.getName()`; en estos bearer el
subject es el email. `RateLimitBucketStore` conserva la clave policy + fingerprint
de identidad en memoria del contexto, independientemente del rollback de datos.
El recuento estático del método de lecturas es 11 solicitudes list/search por USER
A/B y 14 por ADMIN (36 por peer), dentro de los presupuestos 30/60 actuales. Es una
comprobación de fuente, no medición de buckets ni prueba ejecutada; la policy/actor
exactos de los 429 anteriores no quedaron capturados. Los prefijos MATRIX, las
relaciones no coincidentes, los estados y las expectativas de páginas se conservan.
`ClientServiceTest#listingsChooseAdminAndEnabledQueriesAndBlankSearchIsEmpty`,
`#adminListingsAndSearchIncludeDisabledRecordsAndResponsibleFilterHidesThemForUsers`,
`CompanyServiceTest#listingsRespectAdminVisibilityAndBlankSearch`,
`#adminListingsAndBothSearchVisibilityBranchesAreCovered`,
`TaskServiceTest#listingsAndSearchUseVisibilityBranch` y
`#adminListingAndBothSearchVisibilityBranchesAreCovered` son ramas con repos mocks.

## Contacto y métricas

| Caso | Método / ruta | ANON | USER A / USER B | ADMIN | Security → controller → service → query | Evidencia fuente / gap |
|---|---|---|---|---|---|---|
| C-create | POST `/contact-message` | 201 | 201 ambos | 201 | S público → — → C `create`, budgets/transaction/normalización/mail → saveAndFlush | N-contact; M `contactCreationIsPublicAndReturnsCreated`; `ContactServiceTest#createNormalizesFieldsAndNotifies` |
| C-read | GET `/contact-message/{id}` | 401 | 403 ambos | 200; ausente 404 | S → ADMIN → C `getContact` → findById | N-contact; M `adminCanReadAndSearchContacts`, `regularUsersCannotReadContacts` |
| C-list | GET `/contact-message` | 401 | 403 ambos | 200 todos | S → ADMIN → C `getAll` → findAll | N-contact; M `contactAdministrationRequiresAdminRole` |
| C-search | GET `/contact-message/search?query=…` | 401 | 403 ambos | 200; blank vacío | S → ADMIN → C `search` → search | N-contact; `ContactServiceTest#searchAndGetByIdHandleBlankQueryAndMissingContact` |
| Metrics-list | GET `/actuator/metrics` | 401 | 403 ambos | permitido; 200 si expuesto | S ADMIN → actuator (no controller de dominio) → registry (query DB N/A) | `RateLimitIntegrationTest#early429CorsAndMetricsDoNotCountTwiceOrExposeToUser` |
| Metrics-detail | GET `/actuator/metrics/{name}` | 401 | 403 ambos | permitido; 200 sólo métrica existente/expuesta | S ADMIN → actuator → registry (query DB N/A) | `RateLimitIntegrationTest#early429CorsAndMetricsDoNotCountTwiceOrExposeToUser`, detalle existente y ausente, principales Spring Test |

## Auth y estados de sesión

Los endpoints `/api/auth/…` ignoran bearer; credenciales/token **del body** deciden
el resultado, no un rol en Authorization. ANON/A/B/ADMIN tienen las mismas
posibilidades aquí. Bearer inválido no equivale a bearer ausente en otras rutas
públicas. Rate limit puede producir 429 antes de negocio; DTO inválido 400.

| Caso | Método / ruta | Resultado para ANON / A / B / ADMIN | Security → controller → service → query | Evidencia fuente / gap |
|---|---|---|---|---|
| A-register | POST `/auth/register` | 201 USER enabled/pending, sin escalamiento | S público/ignora bearer → — → U `createAdmitted` → uniqueness/save/email del creado | B; M `authRegisterRefreshAndLogoutEndpointsAreMapped` |
| A-login | POST `/auth/login` | 200 si credenciales/estado admitidos; disabled/unknown/password incorrecto 401; verified=false 403 `EMAIL_NOT_VERIFIED`; null compatible | S público/ignora bearer → @Valid → A `login`/authenticationManager → enabled/emailVerified/issueTokens | B/L/N-auth; compatibilidad null con mocks, no login SQL null (esquema NOT NULL) |
| A-login-slash | POST `/auth/login/` | mismo contrato login (único alias declarado) | mismo mapping y capas A-login | B positivo tras confirmar ambas altas; `RateLimitIntegrationTest#early429CorsAndMetricsDoNotCountTwiceOrExposeToUser` negativo unknown |
| A-refresh | POST `/auth/refresh` | 200 rotación single-use; inválido/tipo/expirado/stale/disabled/unconfirmed/ausente/replay 401 | S público/ignora bearer → @Valid → A `refresh` → claims firmados, DB estado/versión, consume ID en memoria | L/N-auth/N-version/N-session/N-refresh-input/L-expiry/restart |
| A-logout | POST `/auth/logout` | 204 idempotente con refresh no vacío, incluso inválido | S público/ignora bearer → @Valid → A `logout` → remueve sólo ID en memoria, query DB N/A | L/N-session/N-refresh-input; access NO revocado inmediatamente |
| A-verify | POST `/auth/verify-email` | 200 válido/consumido idempotente; ausente/expirado 400 `EMAIL_VERIFICATION_FAILED` | S público/ignora bearer → @Valid → A verify → verification token/user DB | B incluye replay HTTP; V cubre expiración/ausencia con repos mocks y reloj controlado |
| A-resend | POST `/auth/resend-verification` | 200 mensaje genérico (unknown/cooldown/confirmado incluidos) | S público/ignora bearer → @Valid → A resend → verification token/user/mail | V (repos/mail mocks); M `emailVerificationAndResendArePublic` (mapping). No se atribuye a estos tests query HTTP/JPA de todas las combinaciones |

Contraseña/rol/enabled persistidos actualizan `User.onUpdate/updatedAt`: rechazan
access y refresh antiguos. Logout no cambia versión de usuario: access sigue
válido hasta expiración o cambio de versión/estado. Refresh IDs viven únicamente
en `AuthService.activeRefreshTokens`, un mapa por instancia, sin tabla/repositorio.
`RateLimitProcessAcceptanceTest#restartLosesBucketsAndRefreshIdsAndExternalGroupsChangeWithoutRebuilding`
verificó la pérdida al reiniciar en la ejecución separada final de reinicio real,
no en la ronda focal de 13 clases. Cookies, lifetime nuevo y revocación inmediata
access no se añaden.

## Operaciones N/A y fronteras

Fuentes: seis controllers anteriores y S. No rellenar la matriz creando endpoints.

| Recurso | Operaciones inexistentes (N/A) | Guarda/consulta N/A |
|---|---|---|
| users | PATCH, ruta separada soft/hard, búsqueda por owner | no mapping en UserController; soft/hard son variantes de DELETE |
| clients | PATCH, ruta separada soft/hard, búsqueda por owner | no mapping en ClientController; responsibleUserId es parámetro de GET existente |
| companies | PATCH, owner/assigned filter, ruta separada soft/hard | no mapping en CompanyController ni ownership en Company |
| tasks | PATCH, owner/assigned filter, ruta separada soft/hard | no mapping en TaskController; assignedUser es relación, no filtro/guarda |
| contact-message | PUT/PATCH/DELETE, soft/hard | no mapping en ContactController |
| auth | GET/list/search/PUT/PATCH/DELETE/soft/hard | AuthController sólo declara POST anteriores |
| metrics | create/update/delete/soft/hard | endpoints de lectura actuator, no recurso CRUD de dominio |

N/A **no** establece un HTTP 404/405 uniforme: filtros pueden actuar antes del
mapping. OPTIONS es transversal permitido por S, no operación CRUD. Swagger
(`/swagger-ui/**`, `/swagger-ui.html`, `/v3/api-docs/**`) es documentación pública
por S; health/otros actuator dependen de exposición y caen en authenticated si
no están exceptuados. Los wildcard de Security no crean rutas. Esta matriz de
dominio no atribuye resultados de negocio a recursos estáticos/documentación.

Inventario, assertions existentes, ejecución nueva y gaps son categorías distintas.
Las operaciones write/delete/relaciones y métricas detalle no quedan certificadas
por el primer corte de lecturas. N-task-hard acota sólo el hard delete de una tarea
enabled existente; no certifica otros deletes, conflictos o toda la DB. Ninguna cantidad de tests demuestra aislamiento
multiusuario inexistente ni sustituye una decisión de producto sobre ownership.
