# Contratos de autorización del backend

Este inventario describe el producto actual, **no una política nueva de aislamiento**.
La cuenta de usuario tiene acceso propio; clientes, empresas y tareas tienen lecturas
globales según estado. Responsable, asignado y filtro por responsable no son dueños
ni authorities. Las pruebas H2 no certifican comportamiento de MySQL.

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
Cada resultado citado queda ligado a su fuente y selector: las lecturas corregidas
tienen evidencia histórica focal, no recertificación de la fuente actual completa.

Tests bajo `backend/src/test/java/com/Guimero/GestionTotal/`:

| Clave | Fuente y métodos concretos | Alcance / límite |
|---|---|---|
| N-account | `AuthorizationContractIntegrationTest#ownAccountAllowedButForeignGetAndPutDeniedWithoutDatabaseChanges` | Nuevo: A→B y B→A GET/PUT 403, GET propio 200, envelope y relectura de todos los campos/versiones DB |
| N-fields | `AuthorizationContractIntegrationTest#userAdministrativePayloadIgnoredByRealMapperAndPersistence` | Nuevo: ambos USER, PUT propio con role ADMIN/enabled false; mapper real preserva role/enabled/confirmación/password en DB |
| N-options | `AuthorizationContractIntegrationTest#userOptionsQueryIncludesOtherConfirmedUsersButExcludesPendingAndDisabled` | Nuevo: query real A/B, conjunto/total; search USER 403 |
| N-admin | `AuthorizationContractIntegrationTest#adminUserSearchIncludesPendingAndDisabledWithRealPagination` | Nuevo: list ADMIN incluye dos cuentas no coincidentes; search MATRIX las excluye, incluye pending/disabled; conjuntos/totales, páginas size 1, query parcial, no-match, blank y página fuera de rango. Assertions verificadas en ronda QA previa; no recertificadas tras aislamiento de identidad |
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

## Usuarios: cuenta propia frente a opciones globales

| Caso | Método / ruta | ANON | USER A / USER B | ADMIN | Security → controller → service → query/mapper | Evidencia fuente / gap |
|---|---|---|---|---|---|---|
| U-create | POST `/users` | 401 | 403 ambos | 201, crea USER enabled/pending | S → `create` ADMIN → U `createAdmitted` → mapper ignora role/estado, fija USER/true/false | B; M `userCreationRequiresAdminAuthentication` |
| U-read | GET `/users/{id}` | 401 | 200 propia / 403 ajena existente | 200 cualquier existente | S → — → U `getById`, email propio y actor enabled → `findById/findByEmail` | N-account; M `userSearchUpdateAndSoftDeleteEndpointsAreMapped`; ADMIN DB positivo gap del corte |
| U-update | PUT `/users/{id}` | 401 | 200 propia / 403 ajena; role/enabled ignorados | 200 puede cambiar role/enabled/password | S → — → U `update` propio o ADMIN, actor enabled → uniqueness, mapper protegido, save | N-account/N-fields/N-version |
| U-list | GET `/users` | 401 | 200 opciones globales enabled + verified true/null | 200 todos | S → — → U `getAll` → query `findByEnabledTrue` explícita / `findAll` | N-options/N-admin/N-legacy; null DB gap, no modificar esquema |
| U-search | GET `/users/search?query=…` | 401 | 403 ambos | 200 global, blank vacío | S → ADMIN → U `search` → `searchAll`; rama interna USER no habilita HTTP | N-options/N-admin; M `userSearchAndDeleteAreForbiddenForRegularUsers` |
| U-soft | DELETE `/users/{id}?hardDelete=false` | 401 | 403 ambos | 204 o 409 por clientes/tareas activos | S → ADMIN → U `delete` → relations, enabled=false/save | M `userSearchUpdateAndSoftDeleteEndpointsAreMapped`; `Services/UserServiceTest#deleteCoversSoftAndHardConflictBranches`; DB/relaciones HTTP gap |
| U-hard | DELETE `/users/{id}?hardDelete=true` | 401 | 403 ambos | 204 o 409 por relaciones incluidas ocultas | S → ADMIN → U `delete` → relations, delete | M `userSearchAndDeleteAreForbiddenForRegularUsers` sólo DELETE default; `UserServiceTest#deleteCoversSoftAndHardConflictBranches`; hard HTTP DB gap |

Cuenta inexistente: 404 `RESOURCE_NOT_FOUND` antes del control propio, a diferencia
de ajena existente (403). Es enumeración diferenciada del contrato actual, no una
promesa de ocultación uniforme. `Services/UserServiceTest#getByIdRestrictsNonAdminAndReturnsOwnUser`
la cubre con mocks; combinación HTTP de ID ausente permanece gap.

## Clientes, empresas y tareas

Actor y recurso son estados distintos. USER no lee un recurso disabled por ID
(404 `RESOURCE_NOT_FOUND`), list o search; ADMIN lo incluye. ID ausente: 404 para
ambos. Enabled ajeno sí es visible. Empresas no tienen dueño/asignado en su modelo.

| Caso | Método / ruta | ANON | USER A / USER B | ADMIN | Security → controller → service → query | Evidencia fuente / gap |
|---|---|---|---|---|---|---|
| CL-create | POST `/clients` | 401 | 201 ambos | 201 | S → — → CL `create`, uniqueness/relaciones enabled → save; responsable no ligado al actor | M `clientCreateUpdateSearchFilterAndSoftDeleteEndpointsAreMapped`; `ClientServiceTest#createResolvesEnabledRelations`; DB autorización write gap |
| CL-read | GET `/clients/{id}` | 401 | 200 global enabled / disabled 404 | 200 incluso disabled | S → — → CL `getClient` → `findById` + estado | N-read |
| CL-list | GET `/clients` | 401 | 200 global enabled | 200 todos | S → — → CL `getAll` → `findByEnabledTrue/findAll` | N-read |
| CL-filter | GET `/clients?responsibleUserId={A/B}` | 401 | 200 filtro solicitado incluso B, enabled | 200 filtro con disabled | S → — → CL `getByResponsibleUser` → query por ID/estado; no owner guard | N-filter |
| CL-search | GET `/clients/search?query=…` | 401 | 200 global enabled | 200 todos | S → — → CL `search` → `searchEnabled/searchAll`, blank vacío | N-read |
| CL-update | PUT `/clients/{id}` | 401 | 200 global enabled; disabled 404 | 200 incluso disabled | S → — → CL `getClient/update`, uniqueness/relaciones enabled → save | M `clientCreateUpdateSearchFilterAndSoftDeleteEndpointsAreMapped`; `ClientServiceTest#updateUsesIdAwareUniquenessChecks`; DB write gap |
| CL-soft | DELETE `/clients/{id}?hardDelete=false` | 401 | 204 enabled; disabled 404 | 204 | S → expresión permite soft → CL `getClient/delete` → enabled=false/save | M método CL anterior; `ClientServiceTest#deleteSoftDisablesAndHardDeleteChecksTasks`; DB gap |
| CL-hard | DELETE `/clients/{id}?hardDelete=true` | 401 | 403 ambos | 204 o 409 por tareas incluidas ocultas | S → ClientController ADMIN para hard → CL `delete` → relations/delete | M `regularUserCanReadClientButCannotHardDelete`, `adminCanUseHardDeleteAndOtherCrudEndpointsAreMapped`; service método anterior; DB gap |
| CO-create | POST `/companies` | 401 | 201 ambos | 201 | S → — → CO `create`, uniqueness → save | M `companyCrudSearchAndSoftDeleteEndpointsAreMapped`; `CompanyServiceTest#createAndUpdateValidateUniqueFields`; DB write gap |
| CO-read | GET `/companies/{id}` | 401 | 200 global enabled / disabled 404 | 200 incluso disabled | S → — → CO `getCompany` → `findById` + estado | N-read |
| CO-list | GET `/companies` | 401 | 200 global enabled | 200 todos | S → — → CO `getAll` → `findByEnabledTrue/findAll` | N-read |
| CO-search | GET `/companies/search?query=…` | 401 | 200 global enabled | 200 todos | S → — → CO `search` → `searchEnabled/searchAll`, blank vacío | N-read |
| CO-update | PUT `/companies/{id}` | 401 | 200 global enabled; disabled 404 | 200 incluso disabled | S → — → CO `getCompany/update`, uniqueness → save | M método CO anterior; `CompanyServiceTest#createAndUpdateValidateUniqueFields`; DB gap |
| CO-soft | DELETE `/companies/{id}?hardDelete=false` | 401 | 204 enabled o 409 clientes activos | 204 o 409 | S → expresión permite soft → CO `delete` → relations/enabled=false/save | M método CO anterior; `CompanyServiceTest#getAndDeleteHandleDisabledAndAssociatedClients`; DB gap |
| CO-hard | DELETE `/companies/{id}?hardDelete=true` | 401 | 403 ambos | 204 o 409 por cualquier cliente | S → CompanyController ADMIN para hard → CO `delete` → relations/delete | M `hardDeleteCompanyIsForbiddenForRegularUsers`; `CompanyServiceTest#missingCompanyAndSuccessfulHardDeleteAreHandled`; ADMIN HTTP DB gap |
| T-create | POST `/tasks` | 401 | 201 ambos | 201 | S → — → T `create`, relaciones enabled/dueDate → save; asignado no ligado al actor | M `taskCrudSearchAndDeleteEndpointsAreMapped`; `TaskServiceTest#createSetsPendingAndResolvesEnabledRelations`; DB write gap |
| T-read | GET `/tasks/{id}` | 401 | 200 global enabled / disabled 404 | 200 incluso disabled | S → — → T `getTask` → `findById` + estado | N-read |
| T-list | GET `/tasks` | 401 | 200 global enabled | 200 todos | S → — → T `getAll` → `findByEnabledTrue/findAll` | N-read |
| T-search | GET `/tasks/search?query=…` | 401 | 200 global enabled | 200 todos | S → — → T `search` → `searchEnabled/searchAll`, joins, blank vacío | N-read |
| T-update | PUT `/tasks/{id}` | 401 | 200 global enabled; disabled 404 | 200 incluso disabled | S → — → T `getTask/update`, relaciones enabled/dueDate → save | M método T anterior; `TaskServiceTest#updateValidatesStatusAndDueDate`; DB gap |
| T-soft | DELETE `/tasks/{id}?hardDelete=false` | 401 | 204 enabled; disabled 404 | 204 | S → — → TaskService expresión permite soft, `getTask/delete` → enabled=false/save | M método T anterior; `TaskServiceTest#deleteSoftDisablesAndHardDeletes`; DB gap |
| T-hard | DELETE `/tasks/{id}?hardDelete=true` | 401 | 403 ambos | 204 | S → **sin guarda controller** → **TaskService @PreAuthorize ADMIN para hard** → delete | N-task-hard añade proxy real/HTTP/DB para tarea enabled existente; M mockea ITaskService y unitario directo no aplica proxy. ANON delete, disabled/ausente y resto de variantes siguen gaps |

N-task-hard usa MockMvc con filtros HTTP, decoder JWT, rol/estado/version DB y servicio
Spring reales; no servidor TCP ni instancia directa para probar `@PreAuthorize`.
Los bearer se emiten con `JwtService.issueTokens` sobre las cuentas persistidas;
no se prueba login en este caso. El único mock del contexto es correo. La fixture
tiene cinco cuentas, una empresa, un cliente y dos tareas; los snapshots proyectan
todos sus campos persistidos y las FK, no tablas ajenas ni ausencia de llamadas save.
La ejecución corresponde a una copia congelada y un único selector; no recertifica
los otros métodos o sus resultados previos. La actualización posterior de esta
metadata cambia el digest documental, sin modificar el test ejecutado ni constituir
otra ronda. No se suman resultados históricos para afirmar 19/106 PASS actuales.
Los seis warnings conocidos
de Mockito/JDK-agent/CDS fueron no fatales; no se alteraron filtros ni budgets.

Paginación compartida: índice base cero, tamaño default 10, máximo 1000; query
requerida en search, trim y blank vacío. `M#pageableUsesZeroBasedIndexAndCapsRequestedSize`
cubre cap/mapping; N-admin verifica conjuntos discriminantes y totalElements en DB.
La primera ronda reforzada de N-read recibió 429 antes de completar las assertions.
Se añadió un sufijo de identidad por método a username/email, sin modificar
solicitudes, assertions, presupuestos ni consultas. La ronda QA histórica del
2026-10-12 completó los tres métodos corregidos en la fuente `2e314…` identificada
arriba; ese resultado no certifica las lecturas en la fuente posterior `2dba0f…`
ni tras esta actualización documental. No se traslada el éxito entre fuentes.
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
| C-create | POST `/contact-message` | 201 | 201 ambos | 201 | S público → — → C `create`, budgets/transaction/normalización/mail → saveAndFlush | M `contactCreationIsPublicAndReturnsCreated`; `ContactServiceTest#createNormalizesFieldsAndNotifies`; rol autenticado DB gap |
| C-read | GET `/contact-message/{id}` | 401 | 403 ambos | 200; ausente 404 | S → ADMIN → C `getContact` → findById | M `adminCanReadAndSearchContacts`, `regularUsersCannotReadContacts`; `ContactServiceTest#searchAndGetByIdHandleBlankQueryAndMissingContact`; HTTP DB gap |
| C-list | GET `/contact-message` | 401 | 403 ambos | 200 todos | S → ADMIN → C `getAll` → findAll | M `contactAdministrationRequiresAdminRole`, `adminCanReadAndSearchContacts`; HTTP DB gap |
| C-search | GET `/contact-message/search?query=…` | 401 | 403 ambos | 200; blank vacío | S → ADMIN → C `search` → search | M mismos métodos C-read; HTTP DB gap |
| Metrics-list | GET `/actuator/metrics` | 401 | 403 ambos | permitido; 200 si expuesto | S ADMIN → actuator (no controller de dominio) → registry (query DB N/A) | `RateLimitIntegrationTest#early429CorsAndMetricsDoNotCountTwiceOrExposeToUser` |
| Metrics-detail | GET `/actuator/metrics/{name}` | 401 | 403 ambos | permitido; 200 sólo métrica existente/expuesta | S ADMIN → actuator → registry (query DB N/A) | Inventariado; autorización detalle gap del corte |

## Auth y estados de sesión

Los endpoints `/api/auth/…` ignoran bearer; credenciales/token **del body** deciden
el resultado, no un rol en Authorization. ANON/A/B/ADMIN tienen las mismas
posibilidades aquí. Bearer inválido no equivale a bearer ausente en otras rutas
públicas. Rate limit puede producir 429 antes de negocio; DTO inválido 400.

| Caso | Método / ruta | Resultado para ANON / A / B / ADMIN | Security → controller → service → query | Evidencia fuente / gap |
|---|---|---|---|---|
| A-register | POST `/auth/register` | 201 USER enabled/pending, sin escalamiento | S público/ignora bearer → — → U `createAdmitted` → uniqueness/save/email del creado | B; M `authRegisterRefreshAndLogoutEndpointsAreMapped` |
| A-login | POST `/auth/login` | 200 si credenciales/estado admitidos; disabled/unknown/password incorrecto 401; verified=false 403 `EMAIL_NOT_VERIFIED`; null compatible | S público/ignora bearer → @Valid → A `login`/authenticationManager → enabled/emailVerified/issueTokens | B/L/N-auth; login legacy null con JWT real gap |
| A-login-slash | POST `/auth/login/` | mismo contrato login (único alias declarado) | mismo mapping y capas A-login | `RateLimitIntegrationTest#early429CorsAndMetricsDoNotCountTwiceOrExposeToUser` observa alias con credenciales desconocidas; positivo alias gap |
| A-refresh | POST `/auth/refresh` | 200 rotación single-use; inválido/tipo/expirado/stale/disabled/unconfirmed/ausente/replay 401 | S público/ignora bearer → @Valid → A `refresh` → claims firmados, DB estado/versión, consume ID en memoria | L/N-auth/N-version/N-session; combinaciones restantes inventariadas/gap |
| A-logout | POST `/auth/logout` | 204 idempotente con refresh no vacío, incluso inválido | S público/ignora bearer → @Valid → A `logout` → remueve sólo ID en memoria, query DB N/A | L/N-session; access NO revocado inmediatamente |
| A-verify | POST `/auth/verify-email` | 200 válido/consumido idempotente; ausente/expirado 400 `EMAIL_VERIFICATION_FAILED` | S público/ignora bearer → @Valid → A verify → verification token/user DB | B/V; replay HTTP real gap, servicio ya tiene assertion |
| A-resend | POST `/auth/resend-verification` | 200 mensaje genérico (unknown/cooldown/confirmado incluidos) | S público/ignora bearer → @Valid → A resend → verification token/user/mail | V; M `emailVerificationAndResendArePublic`; combinaciones HTTP DB gap |

Contraseña/rol/enabled persistidos actualizan `User.onUpdate/updatedAt`: rechazan
access y refresh antiguos. Logout no cambia versión de usuario: access sigue
válido hasta expiración o cambio de versión/estado. Refresh IDs viven únicamente
en `AuthService.activeRefreshTokens`, un mapa por instancia, sin tabla/repositorio.
`RateLimitProcessAcceptanceTest#restartLosesBucketsAndRefreshIdsAndExternalGroupsChangeWithoutRebuilding`
ya verifica pérdida al reiniciar; enlazarlo no afirma su ejecución en una ronda
focalizada. Cookies, lifetime nuevo y revocación inmediata access no se añaden.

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
