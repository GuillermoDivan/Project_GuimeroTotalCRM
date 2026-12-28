# Environment contracts / Contratos de entorno

## English

### Local product configuration

The backend declares the following eight environment names in
`backend/src/main/resources/application.properties`. This is a catalog of explicit
placeholders, not every Spring property that can be overridden. “Required” means
the placeholder has no fallback; it does not promise validation of empty values
or failure before HTTP/DB startup.

| Name | Property and consumer | Declared requirement / fallback | Visibility |
|---|---|---|---|
| `DB_URL` | `spring.datasource.url` → DataSource/JPA | Required, no fallback | Backend private; a JDBC URL can contain credentials/parameters |
| `DB_USERNAME` | `spring.datasource.username` → DataSource | Required, no fallback | Backend private identifier |
| `DB_PASSWORD` | `spring.datasource.password` → DataSource | Required, no fallback | Backend secret |
| `JWT_SECRET` | `security.jwt.secret` → `JwtService` (UTF-8 HMAC key) | Required, no fallback; key constraints delegated to JJWT | Backend secret |
| `FRONTEND_URL` | `security.cors.allowed-origin` → `SecurityConfig`; `app.frontend-url` → `EmailVerificationService` | Optional; both default to `http://localhost:4200` | Publicly observable URL, configured in backend |
| `MAIL_USERNAME` | `spring.mail.username` → JavaMail and sender in `EmailVerificationService` / `ContactNotificationService` | Required, no fallback | Backend private credential/from identity |
| `MAIL_PASSWORD` | `spring.mail.password` → JavaMail | Required, no fallback | Backend secret |
| `CONTACT_NOTIFICATION_TO` | `contact.notification.to` → `ContactNotificationService` | Required, no fallback; not the USER confirmation recipient | Backend private recipient |

[`backend/.env.example`](../backend/.env.example) is **documentary only**: seven
explicit `REPLACE_WITH_*` placeholders and the existing optional local frontend
URL. It is not automatically loaded and is not test configuration. Configure your
own ignored `backend/.env` with local values; never execute/source the template or
put backend values into Angular environments, public assets or browser logs. Do
not copy a host `.env` into test resources. The template neither generates a key
nor changes defaults. The product uses `spring-dotenv` 4.0.0; the test boundary is
different (below).

`FRONTEND_URL` controls both the CORS origin entry and the confirmation link base,
not the browser API URL. CORS also allows `http://localhost:*` and
`http://127.0.0.1:*`, exposes `Retry-After` and has `allowCredentials=false`.
Confirmation links remove trailing slashes and append `/verificar-email?token=…`.

Other current main properties: `GestionTotal`, port 8080, forwarded headers
`none`; JPA `update`, SQL display/format enabled; access/refresh lifetimes
7,200,000/172,800,000 ms, confirmation 86,400,000 ms and resend cooldown 60,000 ms.
SMTP is already `smtp.gmail.com:587`, auth and required STARTTLS, UTF-8,
debug/debug.auth off and three 5,000 ms timeouts. There are no explicit
`MAIL_HOST`/`MAIL_PORT` placeholders. Rate limiting is enabled/enforce, metrics
enabled, concurrency 100, max buckets 10,000, TTL 1h, cleanup 30s; Actuator exposes
health/metrics. `security.rate-limit.policies.*` / `operations.*` use
`RateLimitProperties` with additional Java defaults and its rate-limit validator,
not a general environment validator. These are descriptions, not new settings.

### Browser configuration and consumers

`frontend/src/environments/environment.development.ts` exposes only
`production=false` and `apiUrl=http://localhost:8080/api`: public browser data,
never backend credentials. `environment.ts` exports an empty object.

Eight files under `frontend/src/app/` import `environment.development` directly:

| Consumer | Use of the local API base |
|---|---|
| `services/auth/auth.service.ts` | `/auth`: registration, confirmation, resend, login, logout, refresh |
| `services/client/client-service.ts` | `/clients` |
| `services/company/company-service.ts` | `/companies` |
| `services/task/task-service.ts` | `/tasks` |
| `services/users/user-service.ts` | `/users`, including administrator account creation |
| `services/contact/contact-service.ts` | `/contact-message` |
| `services/rate-limit.service.ts` | Origin/path boundary and operation keys |
| `interceptors/auth.interceptor.ts` | Bearer origin/path boundary and `/auth/refresh` |

`frontend/angular.json` defaults serve to `development` and build to `production`.
The development replacement targets `environment.ts`, not these direct imports.
The builder configuration name `production` is not a statement about a deployed
API destination. Assets are copied from `frontend/public`; the backend template
is outside that input. `frontend/vercel.json` only rewrites SPA routes to
`index.html`, without selecting API configuration.

### Test sources and tooling are separate

| Source / kind | Current configuration and boundary |
|---|---|
| Main properties | Local product placeholders above; no explicit local Spring profile file |
| `backend/src/test/resources/application.properties` | Classpath test resource, **not an active Spring profile named test**: own H2 `gestiontotal-test` in MySQL mode, create-drop, SQL/format off, local CORS, synthetic JWT/mail values, mail localhost:2525 declared. No `app.frontend-url`; the service has a local fallback. Do not assume an automatic merge with main properties of the same name. |
| `QaBoundary` and `backend/pom.xml` | JDK21 guard and dotenv class absence before bootstrap; Surefire/Failsafe exclude `me.paulschwarz:spring-dotenv`. `spring.dotenv.enabled=false` alone does not isolate tests: version 4.0.0 does not implement that switch. The boundary requires owned datasource/schema/profiles and adds loopback:port0/mail-health-off overrides. Fixtures supply mail mocks/no-op implementations; QaBoundary has no explicit guard on the mail bean's type/behavior. |
| `RateLimitHttpAcceptanceTest` | Explicit main property source plus H2/synthetic overrides and mocked mail; not only the classpath test file |
| `RateLimitProcessFixture` / process acceptance | Spring profile `ddos-process-qa`, own H2 `gestiontotal-process-qa`, explicit overrides; no dedicated profile properties file |
| `application-ddos-e2e.properties` / `RateLimitE2EServer` | Spring profile `ddos-e2e`, own H2/create-drop, loopback origin, fixture no-op mail |
| Maven `mysql-it` | Maven test lifecycle profile, not a Spring deployment profile |
| QA tooling | `CRM_QA_REPORT_FILE` selects the Vitest reporter; `CRM_QA_BROWSER_EXECUTABLE` selects the prepared Playwright executable. `CRM_QA_*` run/control bindings are internal tooling, not product environment names or template entries. Child allowlists discard inherited DB/JWT/mail/SPRING/JVM settings; see `scripts/qa-runtime.mjs` and `QaJavaArguments`. |

For existing commands and layer boundaries see [local validation](local-validation.md)
and [local development](local-verification.md#english). Source regression:
`node --test scripts/environment-contracts.test.mjs` (repository root). It reads
public declarations only, without starting Angular, Spring, DB or SMTP; it is not
a measurement of a compiled bundle, effective Spring bootstrapping or universal
secret absence. `EnvironmentContractTest` resolves explicit property sources
without host environment/JVM properties or a Spring context. Existing HTTP
service tests cover request URLs; these source checks do not replace them.

---

## Español

### Configuración local del producto

Los ocho nombres de la tabla inglesa proceden exclusivamente de los placeholders
de `backend/src/main/resources/application.properties`; no son todas las
propiedades Spring sobrescribibles. “Required” significa **sin fallback**, no
validación de vacíos ni garantía de fallo antes de HTTP/DB.

| Nombre | Propiedad y consumidor | Obligatoriedad / fallback declarado | Visibilidad |
|---|---|---|---|
| `DB_URL` | `spring.datasource.url` → DataSource/JPA | Sin fallback | Backend privado; JDBC puede contener credenciales/parámetros |
| `DB_USERNAME` | `spring.datasource.username` → DataSource | Sin fallback | Identificador privado backend |
| `DB_PASSWORD` | `spring.datasource.password` → DataSource | Sin fallback | Secreto backend |
| `JWT_SECRET` | `security.jwt.secret` → `JwtService` (HMAC UTF-8) | Sin fallback; restricciones de clave delegadas a JJWT | Secreto backend |
| `FRONTEND_URL` | `security.cors.allowed-origin` → `SecurityConfig`; `app.frontend-url` → `EmailVerificationService` | Opcional; ambos usan `http://localhost:4200` por defecto | URL observable públicamente, configurada en backend |
| `MAIL_USERNAME` | `spring.mail.username` → JavaMail y remitente en `EmailVerificationService` / `ContactNotificationService` | Sin fallback | Credencial/identidad de remitente privada backend |
| `MAIL_PASSWORD` | `spring.mail.password` → JavaMail | Sin fallback | Secreto backend |
| `CONTACT_NOTIFICATION_TO` | `contact.notification.to` → `ContactNotificationService` | Sin fallback; no es el destinatario de confirmación USER | Destinatario privado backend |

La [plantilla backend](../backend/.env.example) es **sólo documental**, con siete
placeholders explícitos `REPLACE_WITH_*` y la URL local opcional vigente. No se
carga automáticamente, no es configuración test, no genera claves ni defaults
nuevos. Configurá tu propio `backend/.env` ignorado con valores locales: no
ejecutar/source la plantilla ni copiar secretos a environments Angular, assets
públicos, logs browser o recursos test. El producto mantiene spring-dotenv 4.0.0.

`FRONTEND_URL` alimenta CORS y la base del enlace de confirmación, **no la URL API
del browser**. CORS mantiene además patrones localhost/127.0.0.1 con cualquier
puerto, expone `Retry-After` y deshabilita credentials. La confirmación quita
barras finales y agrega `/verificar-email?token=…`.

Las demás propiedades main conservan identidad `GestionTotal`, puerto 8080,
forwarded headers `none`, JPA `update` y SQL/formato visibles; tiempos access
7.200.000 ms, refresh 172.800.000 ms, confirmación 86.400.000 ms y cooldown
60.000 ms. SMTP ya declara `smtp.gmail.com:587`, auth/STARTTLS obligatorio,
UTF-8, debug/debug.auth apagados y tres timeouts de 5.000 ms, sin placeholders
`MAIL_HOST`/`MAIL_PORT`. Rate limiting sigue enabled/enforce, metrics activo,
concurrency100/maxBuckets10000/TTL1h/cleanup30s; Actuator health/metrics.
`policies.*` y `operations.*` consumen `RateLimitProperties`, con defaults Java
adicionales y validador de rate limiting, no validador general de entorno.

### Browser, perfiles y tooling

El environment development sólo publica `production=false` y
`apiUrl=http://localhost:8080/api`; el environment neutral está vacío. Los ocho
consumidores de la tabla anterior (siete services y el interceptor) importan
development directamente: auth, clients, companies, tasks, users (incluida alta
ADMIN), contact-message, boundary rate-limit y boundary Bearer/refresh.
Angular sirve por defecto development y compila por defecto la configuración
llamada production. El replacement development apunta al environment neutral,
no a esos imports directos; ese nombre de builder no define destino API.
Assets usa `frontend/public`, separado de la plantilla backend. Vercel sólo
reescribe rutas SPA a index.html, sin seleccionar API.

La tabla de fuentes test anterior distingue **recurso classpath**, **perfil
Spring**, **perfil Maven** y **configuración Angular**. Testproperties usa H2
propia `gestiontotal-test`/modo MySQL/create-drop/SQLoff, CORS local y JWT/mail
sintéticos; declara mail localhost:2525, no `app.frontend-url`. No activa perfil
test ni implica merge automático con main. `QaBoundary` agrega mail
loopback:port0/healthoff y exige datasource/schema/perfiles propios. Los mocks/no-op
de mail los aportan las fixtures; QaBoundary no tiene una guarda explícita del
tipo/comportamiento del bean mail.
El aislamiento dotenv depende de la ausencia del jar en Surefire/Failsafe y
fixtures, guardas tempranas JDK21 y allowlists: **el flag enabled=false solo no
basta**, spring-dotenv 4.0.0 no lo implementa. Main explícito en aceptación HTTP
y overrides H2, perfil proceso `ddos-process-qa` sin archivo dedicado, perfil
browser `ddos-e2e` con archivo propio y perfil Maven `mysql-it` no son un único
perfil de despliegue. Esas fuentes no acreditan ejecución de sus capas.

`CRM_QA_REPORT_FILE` (reporter Vitest), `CRM_QA_BROWSER_EXECUTABLE` (ejecutable
Playwright preparado) y bindings run/control `CRM_QA_*` son tooling, no variables
de producto ni entradas de la plantilla. Los hijos descartan configuración
DB/JWT/mail/SPRING/JVM heredada mediante allowlists.

Comandos y límites existentes: [validación local](local-validation.md) y
[ejecución del producto](local-verification.md#español). Regresión de fuentes desde raíz:
`node --test scripts/environment-contracts.test.mjs`. Sólo lee declaraciones
públicas; no arranca Angular/Spring/DB/SMTP ni prueba bundle compilado,
autoconfiguración Spring efectiva o ausencia universal de secretos.
`EnvironmentContractTest` resuelve fuentes explícitas sin environment/JVM del
host ni contexto Spring. Los tests HTTP existentes comprueban las URLs de
requests; esta caracterización no los reemplaza.
