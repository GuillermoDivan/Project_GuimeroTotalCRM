# Contratos de autorización del backend

Los clientes, las empresas y las tareas habilitadas se comparten entre las cuentas del equipo. La asignación indica quién es responsable del trabajo. Los permisos se determinan por el rol, el estado del registro y, cuando se trata de la cuenta personal, la identidad de quien realiza la operación.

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

En las tablas, «—» indica que esa capa aplica los controles anteriores sin añadir otra restricción. Cada clave enlaza una regla con los métodos que la comprueban. Los casos con H2 describen ese entorno de prueba. Las pruebas con MySQL se ejecutan por separado.

Tests bajo `backend/src/test/java/com/Guimero/GestionTotal/`:

| Clave | Fuente y métodos concretos | Alcance / límite |
|---|---|---|
| N-account | `AuthorizationContractIntegrationTest#ownAccountAllowedButForeignGetAndPutDeniedWithoutDatabaseChanges` | A→B y B→A GET/PUT 403, GET propio 200, envelope y relectura de todos los campos/versiones DB |
| N-fields | `AuthorizationContractIntegrationTest#userAdministrativePayloadIgnoredByRealMapperAndPersistence` | ambos USER, PUT propio con role ADMIN/enabled false; mapper real preserva role/enabled/confirmación/password en DB |
| N-options | `AuthorizationContractIntegrationTest#userOptionsQueryIncludesOtherConfirmedUsersButExcludesPendingAndDisabled` | query real A/B, conjunto/total; search USER 403 |
| N-admin | `AuthorizationContractIntegrationTest#adminUserSearchIncludesPendingAndDisabledWithRealPagination` | list ADMIN incluye dos cuentas no coincidentes; search MATRIX las excluye, incluye pending/disabled; conjuntos/totales, páginas size 1, query parcial, no-match, blank y página fuera de rango. |
| N-read | `AuthorizationContractIntegrationTest#clientsReadListSearchAndPaginationAreGlobalWithEnabledVisibility`, `#companiesReadListSearchAndPaginationAreGlobalWithEnabledVisibility`, `#tasksReadListSearchAndPaginationAreGlobalWithEnabledVisibility` | ANON list 401, A/B/ADMIN id ajeno, disabled; fixtures no coincidentes con relaciones que evitan MATRIX, expectativas list/search distintas, query parcial/no-match/blank/página vacía. |
| N-filter | `AuthorizationContractIntegrationTest#responsibleUserFilterIsNotAnOwnershipGuard` | A/B/ADMIN solicitan responsable B, conjunto/total y disabled |
| N-task-hard | `AuthorizationContractIntegrationTest#taskHardDeleteThroughRealServiceProxyDeniesUsersAndPhysicallyDeletesForAdmin` | DELETE hard de tarea enabled asignada a B, bearer JWT real A/B/ADMIN; controller enlazado al proxy real de TaskService. USER 403 con envelope exacto y excepción de seguridad de método; tras cada rechazo, flush/clear y relectura de campos/versiones/FK de tareas, clientes, empresas y cuentas fixture. ADMIN 204 sin body y fila físicamente ausente; tarea testigo y padres intactos. |
| N-auth | `AuthorizationContractIntegrationTest#unconfirmedAndDisabledPrincipalsCannotUseAccessOrLogin`, `#databaseRoleOverridesContradictorySignedRoleClaim`, `#genuinelyExpiredSignedAccessAndRefreshRejectedWithoutDatabaseChanges` | JWT firmado real, estados/claim contradictorio/expiración más allá del skew; el mismo refresh expirado lanza `ExpiredJwtException` en `JwtService.extractRefreshClaims` y devuelve HTTP 401, sin activar JTI por reflection; DB sin cambios en rechazos de estado/expiración. No prueba expiración de una entrada previamente activa |
| N-version | `AuthorizationContractIntegrationTest#persistedPasswordChangeVersionsAndRejectsOldAccessAndRefresh`, `#persistedRoleChangeVersionsAndRejectsOldAccessAndRefresh`, `#persistedEnabledChangeVersionsAndRejectsOldAccessAndRefresh` | PUT con bearer obtenido de login ADMIN real, flush/clear/relectura/versionado, rechazo de access/refresh antiguos; DB conserva mutación. Enabled puede rechazar por estado además de versión; no causa exclusiva atribuida |
| N-session | `AuthorizationContractIntegrationTest#realRefreshRotationReplayAndLogoutDoNotRevokeCurrentAccess` | login/rotación/replay/logout idempotente reales, refresh revocado y ambos access vigentes; DB sin cambios |
| N-legacy | `AuthorizationCompatibilityTest#legacyNullConfirmationAcceptedAndDatabaseRoleOverridesClaim`, `#explicitFalseConfirmationRejectedByConverter`, `#legacyNullOptionMappedWithoutChangingItsState` | converter/servicio con repository mock y mapper real; **no query DB ni inserción null** (columna NOT NULL) |
| M | `Controllers/ControllerMockMvcTest` | MockMvc con services mock; mappings/rol/envelope, no ownership/query DB real |
| B | `RateLimitIntegrationTest#bothCreationPathsRemainUserWithEmailConfirmationAndNoEscalation` | ambas altas, USER pending, email asignado, login previo prohibido y confirmación; no duplicado |
| V | `Services/EmailVerificationServiceTest#createAndSendPersistsHashedTokenAndSendsEmail`, `#verifyMarksAccountAndSecondConfirmationIsIdempotent`, `#verifyRejectsMissingAndExpiredTokens`, `#resendHonorsCooldownAndDoesNotRevealUnknownEmail`, `#resendReplacesExpiredCooldownToken` | servicios/mocks, destinatario/hash/replay/expiración/cooldown |
| L | `Services/AuthServiceTest#loginAuthenticatesAndIssuesTokensForEnabledUser`, `#loginRejectsDisabledOrUnknownUser`, `#refreshRotatesTokenAndRejectsReplay`, `#refreshRejectsMalformedAndStaleTokens`, `#refreshRejectsExpiredActiveEntryAndCurrentHelpersRequireAuthentication`, `#logoutRevokesKnownTokenAndIsIdempotentForInvalidToken` | claims/JWT mockeados; complementados, no presentados como JWT real |
| N-guards | `AuthorizationContractIntegrationTest#anonymousCrudAndUserAdministrativeWritesCannotChangeTheGraph` | ANON GET id/list/search/POST/PUT/DELETE soft/hard en los cuatro recursos: 401; A/B hard: 403, users POST/soft: 403. Relectura del grafo tras cada grupo/negativo ANON |
| N-missing | `AuthorizationContractIntegrationTest#missingAccountsRemainDistinctFromForbiddenAccountsAndAdminCanReadOthers` | GET/PUT ID ausente A/B/ADMIN: 404 frente al 403 ajeno existente; ADMIN lee A/B/pending/disabled; grafo intacto |
| N-write | `AuthorizationContractIntegrationTest#clientsGlobalWritesPreserveVisibilityAndAdminHardDelete`, `#companiesGlobalWritesPreserveVisibilityAndAdminHardDelete`, `#tasksGlobalWritesPreserveVisibilityAndAdminHardDelete` | POST A/B/ADMIN real, responsable/asignado B; otro USER actualiza y soft-delete. Campos/estado/FK persistidos; disabled PUT/soft A/B 404 y grafo intacto; ADMIN restaura y hard-delete físico. GET/PUT/soft ausente 404 por actor, hard ausente ADMIN 404 |
| N-delete | `AuthorizationContractIntegrationTest#deleteConflictsIncludeHiddenRelationsAndPreserveTheGraph`, `#adminUserSoftHardAndMissingDeleteUseRealPersistence` | 409 soft users/company con relaciones activas; 409 hard users/client/company incluso hijos ocultos, grafo intacto. Soft permite hijos ocultos, ADMIN soft/hard users y ausencia física/404 comprobados |
| N-contact | `AuthorizationContractIntegrationTest#contactIsPublicButAllAdministrativeReadsRequireAdmin` | POST ANON/A/B/ADMIN persiste; GET id/list/search ANON 401/A/B 403 y contactos intactos. ADMIN detalle/list/search/páginas/conjuntos/no-match/blank/ausente |
| N-refresh-input | `AuthorizationContractIntegrationTest#refreshRejectsWrongTypeMissingAndIneligibleAccountsWithoutChangingPersistence` | Refresh firmado de cuenta eliminada/pending/disabled o ID no registrado, access usado como refresh/malformed: 401; refresh como bearer: 401; body vacío refresh/logout: 400 con errors.refresh, logout malformed: 204. No todos los rechazos aíslan causa única |
| L-expiry/restart | `Services/AuthServiceTest#registeredRefreshExpiresAfterClockAdvanceEvenWhenParserStillAcceptsIt`, `#newServiceInstanceLosesRefreshRegistryButOriginalInstanceStillRotatesOnce`; `RateLimitProcessAcceptanceTest#restartLosesBucketsAndRefreshIdsAndExternalGroupsChangeWithoutRebuilding` | Reloj y claims simulados para la expiración. El caso de reinicio usa procesos Java propios, TCP local y H2. |

N-options comprueba la paginación del listado de usuarios y N-read verifica el identificador de cada detalle. B valida los destinatarios, la confirmación idempotente y el inicio de sesión por `/auth/login/`. La prueba de métricas usa identidades de Spring Test y distingue entre una métrica registrada y otra ausente.

## Usuarios: cuenta propia frente a opciones globales

| Caso | Método / ruta | ANON | USER A / USER B | ADMIN | Security → controller → service → query/mapper | Pruebas relacionadas |
|---|---|---|---|---|---|---|
| U-create | POST `/users` | 401 | 403 ambos | 201, crea USER enabled/pending | S → `create` ADMIN → U `createAdmitted` → mapper ignora role/estado, fija USER/true/false | B; M `userCreationRequiresAdminAuthentication` |
| U-read | GET `/users/{id}` | 401 | 200 propia / 403 ajena existente | 200 cualquier existente | S → — → U `getById`, email propio y actor enabled → `findById/findByEmail` | N-account/N-missing/N-guards |
| U-update | PUT `/users/{id}` | 401 | 200 propia / 403 ajena; role/enabled ignorados | 200 puede cambiar role/enabled/password | S → — → U `update` propio o ADMIN, actor enabled → uniqueness, mapper protegido, save | N-account/N-fields/N-version |
| U-list | GET `/users` | 401 | 200 opciones globales enabled + verified true/null | 200 todos | S → — → U `getAll` → query `findByEnabledTrue` explícita / `findAll` | N-options/N-admin/N-legacy; compatibilidad con null mediante mocks, columna SQL NOT NULL |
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

| Caso | Método / ruta | ANON | USER A / USER B | ADMIN | Security → controller → service → query | Pruebas relacionadas |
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
`AuthorizationContractIntegrationTest#anonymousTaskHardDeleteDeniedWithoutDatabaseChanges`
añade el negativo ANON sin bearer para la misma variante hard: exige 401,
AUTHENTICATION_FAILED, las cuatro claves exactas del envelope, errors vacío y
mensaje «Autenticación requerida». Compara tras flush/clear y consultas reales
el grafo fixture (cuentas, empresa, cliente, tarea objetivo y testigo), incluidos
campos, timestamps y claves externas. El caso utiliza Spring, MockMvc y H2.

Paginación compartida: índice base cero, tamaño default 10, máximo 1000; query
requerida en search, trim y blank vacío. `M#pageableUsesZeroBasedIndexAndCapsRequestedSize`
cubre cap/mapping; N-admin verifica conjuntos discriminantes y totalElements en DB.
El límite de búsquedas se comparte por identidad autenticada. `AuthenticatedRateLimitFilter` usa `authentication.getName()`, que en estos tokens corresponde al correo. `RateLimitBucketStore` conserva la política y la huella de esa identidad en memoria, incluso después de revertir una transacción de prueba.

`ClientServiceTest#listingsChooseAdminAndEnabledQueriesAndBlankSearchIsEmpty`,
`#adminListingsAndSearchIncludeDisabledRecordsAndResponsibleFilterHidesThemForUsers`,
`CompanyServiceTest#listingsRespectAdminVisibilityAndBlankSearch`,
`#adminListingsAndBothSearchVisibilityBranchesAreCovered`,
`TaskServiceTest#listingsAndSearchUseVisibilityBranch` y
`#adminListingAndBothSearchVisibilityBranchesAreCovered` son ramas con repos mocks.

## Contacto y métricas

| Caso | Método / ruta | ANON | USER A / USER B | ADMIN | Security → controller → service → query | Pruebas relacionadas |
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

| Caso | Método / ruta | Resultado para ANON / A / B / ADMIN | Security → controller → service → query | Pruebas relacionadas |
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
comprueba que al reiniciar el servicio se pierde el registro de renovaciones.

## Rutas y métodos HTTP

Los métodos publicados figuran en las tablas de cada recurso. Las bajas lógicas y físicas usan la misma ruta `DELETE`, con el parámetro `hardDelete`. El parámetro `responsibleUserId` filtra el listado de clientes. Las rutas de contacto permiten enviar y consultar mensajes, las de autenticación usan `POST` y las métricas son de solo lectura.

Los filtros de seguridad pueden responder antes de que Spring resuelva el método y la ruta. `OPTIONS` está permitido de forma transversal. Swagger y OpenAPI son públicos en `/swagger-ui/**`, `/swagger-ui.html` y `/v3/api-docs/**`. Los demás endpoints de Actuator dependen de su configuración de exposición y requieren autenticación salvo que tengan una excepción explícita.
