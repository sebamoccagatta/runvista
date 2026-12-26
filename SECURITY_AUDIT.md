# Auditoría de seguridad — Runvista (preproducción)

- **Fecha:** 2026-11-30
- **Commit auditado:** `db01145` (rama `main`)
- **Tipo:** revisión de código fuente, arquitectura y configuración, con verificaciones dinámicas locales no destructivas.
- **Veredicto:** **CONDITIONAL GO** (ver [Veredicto final](#veredicto-final)).

> Esta auditoría no constituye una garantía absoluta de seguridad. Cada hallazgo indica qué fue verificado y qué queda pendiente de validar.

## Resumen ejecutivo

**Estado general:** bueno en confidencialidad e integridad, débil en disponibilidad. El control de acceso está centralizado y aplicado en todos los endpoints privados. No se encontró ningún IDOR, BOLA ni escalada de privilegios. Las entradas se validan del lado del servidor con listas blancas estrictas. Los secretos de sesión, invitación y OBS se generan con 256 bits de entropía.

El riesgo principal es la **denegación de servicio barata**: no hay rate limiting ni cuotas por usuario, y varios límites son globales. Un solo actor anónimo puede impedir todos los inicios de sesión. Un solo usuario con una cuenta gratuita de Twitch puede agotar el cupo global de conexiones en vivo de OBS para toda la plataforma.

**Nivel de riesgo:** MEDIO.

| Severidad | Cantidad |
| --------- | -------- |
| CRITICAL  | 0        |
| HIGH      | 0        |
| MEDIUM    | 3        |
| LOW       | 4        |
| INFO      | 7        |

**Principales riesgos:**

1. Agotamiento del cupo global de conexiones SSE de OBS y de miembros por un único usuario (RV-SEC-01).
2. Bloqueo de todos los inicios de sesión agotando el almacén de `state` de OAuth, sin autenticación (RV-SEC-02).
3. Ausencia total de rate limiting y de cuotas de recursos por usuario (RV-SEC-03).

**Bloqueantes para un lanzamiento público:** RV-SEC-01, RV-SEC-02 y RV-SEC-03, que se resuelven en conjunto (ver P0). Además, las verificaciones de infraestructura de RV-SEC-14.

**Alcance:** todo el monorepo (`apps/api`, `apps/web`, `packages/*`), las migraciones de Prisma, `infra/compose.yaml`, el workflow de CI, la configuración remota de GitHub (solo lectura), las dependencias y el historial de Git.

**Limitaciones:**

- No hay configuración de despliegue en el repositorio (Dockerfile, reverse proxy, hosting del frontend). TLS, HSTS, CSP del frontend, backups y monitoreo no se pudieron verificar.
- `apps/api/.env.example` e `infra/.env.example` no se pudieron leer: la configuración de permisos del entorno lo impide. Solo se clasificaron valores puntuales desde el historial de Git, sin reproducirlos (ver RV-SEC-07).
- No se hizo una prueba de punta a punta con Twitch real ni con dos cuentas reales.
- No se consultó documentación externa (Context7). El comportamiento de Fastify citado se verificó empíricamente con `app.inject`.
- La alerta de "Dependabot alerts" y code scanning se consultó por API: están deshabilitados o sin análisis. Algunas consultas requieren permisos de administración que no se usaron.

## Estado de remediación

Actualizado el 2026-11-30: P0 mergeado en `7abb51f` (#25); P1 en la rama `fix/security-p1-hardening`. Los hallazgos de abajo se conservan tal como se auditaron sobre `db01145`.

Actualizado el 2026-12-02:

- P1 (RV-SEC-04, RV-SEC-05 y RV-SEC-06 en la API) quedó mergeado en `999fcc0` (#26): los "pendiente de merge" de la tabla ya no aplican.
- El despliegue de producción pasa a ser distribuido (Netlify + Northflank + Neon, [ADR 0007](docs/decisions/0007-despliegue-distribuido.md)). El punto del checklist "SPA y API servidas desde el mismo origen" se reemplaza por CORS con lista exacta de orígenes y credenciales; la verificación de `Origin` en escrituras (RV-SEC-04) y `SameSite=Lax` no cambian. `TRUST_PROXY` sigue pendiente de confirmar contra el ingress real ([deployment-distributed.md](docs/architecture/deployment-distributed.md)).
- RV-SEC-07 **cerrado** el 2026-12-02: la persona responsable del proyecto confirmó que la contraseña histórica de `apps/api/.env.example` siempre fue ficticia. No requiere rotación.

| Hallazgo  | Estado                                                        | Verificación                                                                                                                                                                       |
| --------- | ------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| RV-SEC-01 | **Corregido** (`7abb51f`)                                     | Tope por IP (30), por overlay (5) y por usuario (10) en los canales en vivo. Tests de integración con conexiones reales.                                                           |
| RV-SEC-02 | **Corregido** (`7abb51f`)                                     | El `state` pendiente viaja en la cookie firmada; el servidor ya no guarda nada por cada login. Reproducido de nuevo: 3000 logins aceptados y el login legítimo posterior completa. |
| RV-SEC-03 | **Corregido** (`7abb51f`)                                     | Rate limiting por IP con reglas por tipo de ruta y cuotas por usuario (25 partidas, 10 overlays por partida, 500 Pokémon por partida).                                             |
| RV-SEC-04 | **Corregido** (pendiente de merge)                            | Toda escritura exige `Origin` permitido, sin depender de la ruta. Tests: `/api/%72uns`, `/%61pi/runs` y `/API/runs` sin `Origin` → `403`.                                          |
| RV-SEC-05 | **Corregido** (pendiente de merge)                            | `setErrorHandler` global: `5xx` devuelve `INTERNAL_SERVER_ERROR` sin el mensaje y lo registra completo; `4xx` conserva la forma de Fastify.                                        |
| RV-SEC-06 | **Corregido en la API** (pendiente de merge); SPA documentada | Headers globales en la API (HSTS solo en producción). Los de la SPA dependen del hosting: ver [security-headers.md](docs/architecture/security-headers.md).                        |
| RV-SEC-07 | **Cerrado** (2026-12-02)                                      | Confirmado por la persona responsable: la contraseña del ejemplo siempre fue ficticia. Sin rotación necesaria.                                                                     |
| RV-SEC-08 | Abierto                                                       | El rate limiting, los cupos de conexión y el bus de eventos siguen en memoria de una instancia.                                                                                    |

**Limitaciones de lo corregido:**

- Los cupos por usuario se comprueban dentro de la transacción de creación, pero con solicitudes simultáneas pueden superarse por muy poco. Son un freno al abuso, no un límite exacto.
- Los topes de conexión por IP son por IP del cliente. Un atacante con muchas IPs distintas sigue teniendo el techo global (500) como única barrera; no se abordó una defensa distribuida.
- El rate limiting depende de que la API vea la IP real: en producción hay que declarar `TRUST_PROXY` (ver [0005](docs/decisions/0005-limites-de-abuso-y-disponibilidad.md)).
- Hallazgo adicional durante la remediación: en este Fastify, `trustProxy` numérico se ignora (la IP seguía siendo la del proxy). Se resolvió traduciendo el número a una función; sin eso, todos los usuarios habrían compartido un contador.

## Inventario técnico

### Stack

| Capa           | Tecnología                                                                 |
| -------------- | -------------------------------------------------------------------------- |
| Runtime        | Node.js 22, pnpm 10.34.9 (workspaces)                                      |
| API            | Fastify 5.12.8, `@fastify/cookie` 11, Zod 4.6                              |
| Base de datos  | PostgreSQL 17 (Docker local), Prisma 7.10.1 con `@prisma/adapter-pg`       |
| Frontend       | React 19.3, React Router 7.18, Vite 8.3, Tailwind 4.3                      |
| Paquetes       | `@runvista/pokemon`, `@runvista/overlay-engine`, `@runvista/ui`            |
| Servicios ext. | Twitch OAuth (`id.twitch.tv`, API Helix); sprites de PokeAPI en GitHub raw |
| CI             | GitHub Actions (`ci.yml`: formato, lint, tests, build)                     |

### Componentes y superficie de exposición

- **API** (`apps/api`): 36 rutas. Escucha en `127.0.0.1:3211` por defecto.
  - **Públicas sin sesión:** `GET /api/health`, `GET /api/auth/twitch/login`, `GET /api/auth/twitch/callback`, `GET /api/obs/overlays/:token`, `GET /api/obs/overlays/:token/events` (SSE).
  - **Con sesión:** `/api/auth/me`, `/api/auth/logout`, `/api/runs/**`, `/api/invitations/:token(/accept)`.
- **Frontend** (`apps/web`): SPA. Rutas públicas `/`, `/obs/:token` (fuente de navegador de OBS) e `/invite/:token`. El resto requiere sesión.
- **Base de datos:** solo publicada en `127.0.0.1:5434` en desarrollo.
- **No hay CORS configurado.** El frontend y la API deben compartir origen en producción (reverse proxy), igual que el proxy de Vite en desarrollo.

### Datos sensibles

| Dato                         | Dónde                     | Protección                                     |
| ---------------------------- | ------------------------- | ---------------------------------------------- |
| Token de sesión              | Cookie `runvista_session` | 256 bits, solo hash SHA-256 en DB, 7 días      |
| Token de invitación          | URL `/invite/:token`      | 256 bits, solo hash en DB, 7 días, un solo uso |
| Token OBS                    | URL `/obs/:token`         | 256 bits, **en claro** en DB (recuperable)     |
| `twitchId`, `displayName`    | Tabla `User`              | `twitchId` solo se devuelve al propio usuario  |
| Secreto de cliente de Twitch | Variable de entorno       | No versionado; firma la cookie de `state`      |
| Tokens de acceso de Twitch   | —                         | No se persisten: se usan solo durante el login |

### Fronteras de confianza

1. **Navegador → API:** toda entrada se valida con Zod en el servidor. La autorización se decide en los servicios, nunca en el frontend.
2. **OBS (sin sesión) → API:** solo lectura, mediante un token opaco. La respuesta se limita a layout, equipo publicado y medallas.
3. **API → Twitch:** intercambio de código, validación del token y consulta del usuario. Se verifica que el `user_id` del token coincida con el usuario devuelto.
4. **API → PostgreSQL:** solo mediante Prisma, sin SQL crudo.
5. **Paquetes compartidos:** `overlay-engine` valida el layout tanto en la API como en la web con el mismo código. Es la frontera que protege el overlay público contra configuraciones manipuladas.

### Modelo de amenazas

| Actor                       | Objetivo                                   | Controles existentes                            | Riesgo residual            |
| --------------------------- | ------------------------------------------ | ----------------------------------------------- | -------------------------- |
| Anónimo en internet         | Tumbar el login o la API                   | Límite global de `state`, body limit 1 MB       | **Alto (RV-SEC-02/03)**    |
| Usuario autenticado         | Leer o modificar partidas ajenas           | `requireRunAction`, filtros `ownerId`           | Bajo                       |
| Usuario autenticado         | Agotar recursos compartidos                | Cupos SSE solo por run y globales               | **Alto (RV-SEC-01/03)**    |
| Colaborador                 | Escalar a dueño (config, overlays, borrar) | Matriz de permisos en servidor                  | Bajo                       |
| Colaborador quitado         | Seguir leyendo o escribiendo               | Acceso por consulta en cada request; SSE cierra | Bajo                       |
| Quien obtiene un enlace OBS | Modificar la partida o ver datos privados  | Token de solo lectura, respuesta mínima         | Bajo                       |
| Sitio malicioso (CSRF)      | Escribir con la sesión de la víctima       | SameSite=Lax + verificación de `Origin`         | Bajo (ver RV-SEC-04)       |
| Atacante con acceso a la DB | Robar sesiones o invitaciones              | Solo hashes                                     | Bajo (tokens OBS en claro) |

## Hallazgos detallados

### RV-SEC-01 — Un solo usuario puede agotar el cupo global de conexiones en vivo

- **Severidad:** MEDIUM — CVSS 3.1 `AV:N/AC:L/PR:L/UI:N/S:U/C:N/I:N/A:H` = 6.5
- **Estado:** Confirmado por análisis de código.
- **Categoría:** OWASP API4:2023 (Unrestricted Resource Consumption), CWE-770.
- **Archivos:**
  - `apps/api/src/modules/run-overlays/overlay-stream.config.ts:2-6`
  - `apps/api/src/modules/run-overlays/obs-overlay.routes.ts:189-202`
  - `apps/api/src/modules/runs/run-events.routes.ts:56-68`
- **Descripción:** los canales SSE de OBS tienen un tope de 20 conexiones por partida y 500 en total. Los de miembros, 30 por partida y 500 en total. No hay límite por usuario ni por IP, y crear partidas, overlays y tokens OBS no tiene cuota.
- **Evidencia:** las rutas comparan `getSubscriberCount(runId)` y `getTotalSubscriberCount()` contra la configuración y responden `503` al superarlas. Ninguna consulta identifica a quién abre la conexión.
- **Causa raíz:** el límite global protege al servidor, pero se comparte entre todos los usuarios sin aislamiento.
- **Impacto:** con una cuenta gratuita, alguien crea unas 25 partidas con un overlay cada una y abre 20 conexiones por enlace. Así llega a 500, y **todos los overlays de OBS de la plataforma** reciben `503` mientras las mantenga abiertas. Lo mismo vale para el canal de miembros, con 17 partidas.
- **Condiciones:** una cuenta de Twitch y mantener conexiones HTTP abiertas.
- **Corrección:**
  - Límite de conexiones por usuario o por IP (por ejemplo, 10 conexiones de miembro por usuario y 5 por token OBS).
  - Cuotas de partidas y overlays por usuario.
  - Rate limiting en la creación de tokens OBS.
  - Para escalar, mover el conteo a un almacén compartido (ver RV-SEC-08).
- **Pruebas de regresión:** con 500 conexiones abiertas por un usuario, otro usuario todavía puede conectar su overlay; un usuario no puede superar su propio cupo.
- **Complejidad:** media.
- **¿Bloquea el despliegue?** Sí, para un lanzamiento público.

### RV-SEC-02 — Denegación de servicio del inicio de sesión por agotamiento del `state` de OAuth

- **Severidad:** MEDIUM — CVSS 3.1 `AV:N/AC:L/PR:N/UI:N/S:U/C:N/I:N/A:L` = 5.3
- **Estado:** Confirmado (verificación dinámica local).
- **Categoría:** OWASP API4:2023, CWE-400.
- **Archivos:**
  - `apps/api/src/modules/auth/twitch.state-store.ts:4,17-18`
  - `apps/api/src/modules/auth/twitch.routes.ts:77-78`
- **Descripción:** `GET /api/auth/twitch/login` es público y cada llamada guarda un `state` en memoria durante 10 minutos. Con 1000 pendientes, `issue()` lanza una excepción.
- **Evidencia:** con `app.inject`, 1000 llamadas devolvieron `302`. La llamada 1001 devolvió `500` con `"message":"Too many pending OAuth requests"`.
- **Causa raíz:** tope global sin aislamiento por cliente, combinado con la falta de rate limiting.
- **Impacto:** cualquiera, sin cuenta, impide todos los inicios de sesión nuevos con unas 100 solicitudes por minuto. Las sesiones existentes siguen funcionando.
- **Condiciones:** ninguna.
- **Corrección:** el `state` ya viaja firmado en una cookie HttpOnly (`runvista_twitch_state`). Se puede hacer la validación **sin estado en el servidor**: incluir la expiración dentro del valor firmado y verificar firma, vencimiento y coincidencia con el parámetro. Si se quiere conservar la protección contra reutilización, guardar solo los `state` _consumidos_ hasta que venzan. Complementar con rate limiting por IP en `/api/auth/twitch/*`.
- **Pruebas de regresión:** 2000 llamadas a `/login` no impiden un login válido; un `state` reutilizado o vencido sigue siendo rechazado.
- **Complejidad:** baja.
- **¿Bloquea el despliegue?** Sí.

### RV-SEC-03 — Sin rate limiting ni cuotas de recursos

- **Severidad:** MEDIUM
- **Estado:** Confirmado (no existe ningún mecanismo en el código; `@fastify/rate-limit` no está instalado).
- **Categoría:** OWASP API4:2023, CWE-770, CWE-799.
- **Archivos:** `apps/api/src/app.ts` (sin plugin de límites); servicios de `runs`, `run-pokemon`, `run-overlays` y `run-collaborators` (sin cuotas).
- **Descripción:** ningún endpoint limita la frecuencia de solicitudes. Un usuario puede crear partidas, Pokémon y overlays sin tope; las invitaciones sí tienen tope por partida (10/10).
- **Impacto:** crecimiento de la base de datos sin control y consumo de CPU por inundación de escrituras. Es la condición que hace explotables RV-SEC-01 y RV-SEC-02. Los endpoints públicos de OBS consultan la base en cada solicitud.
- **Condiciones:** para escrituras, una cuenta; para OBS y login, ninguna (los tokens OBS no se pueden adivinar, pero un token válido se puede repetir).
- **Corrección:**
  - Rate limiting global y por ruta, con claves por usuario autenticado o por IP, incluyendo login, callback, aceptar invitación y escrituras.
  - Cuotas por usuario: partidas, Pokémon por partida y overlays por partida.
  - Configurar `trustProxy` para que la IP sea la real detrás del reverse proxy.
- **Pruebas de regresión:** superar el umbral devuelve `429` con `Retry-After`; superar la cuota devuelve un error de negocio.
- **Complejidad:** media. Requiere autorizar una dependencia nueva o implementarlo a mano.
- **¿Bloquea el despliegue?** Sí, junto con RV-SEC-01 y RV-SEC-02.

### RV-SEC-04 — La verificación de `Origin` se evita con una ruta codificada

- **Severidad:** LOW
- **Estado:** Confirmado (verificación dinámica local).
- **Categoría:** OWASP A01:2021, CWE-352, CWE-180 (validar antes de canonicalizar).
- **Archivo:** `apps/api/src/app.ts:62-70,122-124`
- **Descripción:** el hook `onRequest` decide si exigir `Origin` comparando la URL cruda (`request.url`) con `/api/runs` y `/api/invitations/`. Fastify decodifica la ruta antes de enrutar, así que `/api/%72uns` llega al handler de `/api/runs` sin pasar la verificación.
- **Evidencia:** sin header `Origin`, `POST /api/runs` → `403`; `POST /api/%72uns` → `201`; `POST /%61pi/runs` → `201`.
- **Impacto:** se pierde una de las dos capas anti-CSRF. La cookie de sesión es `SameSite=Lax`, así que un sitio de otro dominio no puede enviarla en un `POST`. El riesgo real queda para atacantes _same-site_, por ejemplo un subdominio hermano bajo el mismo dominio registrable.
- **Condiciones:** contexto same-site o un navegador que no respete SameSite.
- **Corrección:** exigir `Origin` válido en **todo** método de escritura bajo `/api/`, sin depender de la ruta. Alternativamente, usar la ruta ya resuelta (`request.routeOptions.url`) en un hook `preHandler`.
- **Pruebas de regresión:** `POST /api/%72uns` y `POST /%61pi/runs` sin `Origin` responden `403`.
- **Complejidad:** baja.
- **¿Bloquea el despliegue?** No.

### RV-SEC-05 — Las respuestas 500 incluyen el mensaje interno de la excepción

- **Severidad:** LOW
- **Estado:** Confirmado (verificación dinámica local).
- **Categoría:** OWASP A05:2021, CWE-209.
- **Archivo:** `apps/api/src/app.ts` (no define `setErrorHandler`; se usa el manejador por defecto de Fastify).
- **Evidencia:** un servicio que lanza `Error('INTERNAL-DETAIL: ...')` produce `{"statusCode":500,"error":"Internal Server Error","message":"INTERNAL-DETAIL: ..."}`. El caso real del login también devolvió `"Too many pending OAuth requests"`.
- **Impacto:** los errores no controlados de Prisma pueden revelar nombres de tablas, columnas, restricciones y fragmentos de la consulta. Esto facilita el reconocimiento. No se observaron secretos en esos mensajes.
- **Corrección:** `setErrorHandler` que registre el error completo y devuelva un mensaje genérico para `>= 500`. Conservar los mensajes de validación `4xx` propios.
- **Pruebas de regresión:** una excepción con texto interno devuelve un `500` sin ese texto, y el log lo conserva.
- **Complejidad:** baja.
- **¿Bloquea el despliegue?** No.

### RV-SEC-06 — Sin headers de seguridad en la API; los del frontend no están definidos

- **Severidad:** LOW
- **Estado:** Confirmado para la API; requiere validación para el frontend.
- **Categoría:** OWASP A05:2021, CWE-693, CWE-1021 (clickjacking).
- **Evidencia:** `GET /api/health` no devuelve `Content-Security-Policy`, `Strict-Transport-Security`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy` ni `Permissions-Policy`. Algunas rutas sí agregan `nosniff` y `no-referrer` puntualmente. El repositorio no define cómo se sirve la SPA.
- **Impacto:** las páginas con acciones (quitar colaborador, revocar enlace OBS, borrar partida) podrían enmarcarse para clickjacking. Sin HSTS, un primer acceso podría degradarse a HTTP. El riesgo de XSS hoy es bajo (ver controles), pero no hay CSP como segunda capa.
- **Corrección:** en el reverse proxy o el hosting de la SPA:
  - `Content-Security-Policy: default-src 'self'; img-src 'self' https://raw.githubusercontent.com data:; frame-ancestors 'none'; base-uri 'none'; object-src 'none'` (ajustar a los recursos reales).
  - `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer` (protege los tokens de `/obs/:token` y `/invite/:token`) y `Permissions-Policy` restrictiva.
  - En la API, `nosniff` y `no-store` globales.
- **Pruebas de regresión:** comprobar los headers en el entorno de staging con `curl -I`.
- **Complejidad:** baja.
- **¿Bloquea el despliegue?** No por sí mismo; forma parte del checklist de producción.

### RV-SEC-07 — `.env.example` versionado con una contraseña de base de datos no genérica

- **Severidad:** LOW
- **Estado:** Requiere validación adicional.
- **Categoría:** CWE-798 (si fuera una credencial real).
- **Archivo:** `apps/api/.env.example` (línea de `DATABASE_URL`), presente en 4 commits del historial.
- **Evidencia (sin reproducir valores):** el `DATABASE_URL` de ejemplo trae una contraseña inline que no coincide con los marcadores habituales (`postgres`, `password`, `changeme`, etc.). El valor de `TWITCH_CLIENT_SECRET` **no** tiene forma de secreto real de Twitch.
- **Impacto:** nulo si es un valor de desarrollo local que no se reutiliza. Si coincide con una contraseña real o de producción, queda expuesta en un repositorio **público**.
- **Corrección:** confirmar que es un valor de ejemplo. Si no lo es, rotarlo y reemplazarlo por un marcador evidente. Rotar no borra el historial; si la contraseña era real, considerarla comprometida.
- **Complejidad:** baja.
- **¿Bloquea el despliegue?** Solo si resulta ser una credencial real.

### RV-SEC-08 — Estado de seguridad en memoria de una única instancia

- **Severidad:** INFO
- **Estado:** Confirmado por código (limitación conocida AUD-08 en `docs/architecture/overlays.md`).
- **Archivos:** `twitch.state-store.ts`, `overlay-events.ts`.
- **Descripción:** el `state` de OAuth, el bus de eventos y los conteos de conexiones viven en memoria.
- **Impacto:** con dos instancias, el login falla aleatoriamente y los avisos en vivo no llegan. Al reiniciar se pierden los logins en curso. Los cupos de RV-SEC-01 serían por instancia.
- **Corrección:** desplegar una sola instancia mientras tanto; para escalar, usar estado firmado sin servidor (RV-SEC-02) y Redis Pub/Sub para eventos y conteos.

### RV-SEC-09 — Dependencias con avisos conocidos (sin superficie explotable en producción)

- **Severidad:** INFO
- **Estado:** Confirmado (`pnpm audit`); explotabilidad descartada.
- **Detalle:**
  - `tinypool <2.1.2` (2 × CRITICAL, prototype pollution → RCE en opciones de worker) y `vitest`/`@vitest/mocker <4.1.12` (3 × MODERATE): solo herramientas de test, ausentes del runtime. La explotación requiere controlar las opciones del runner o el servidor de desarrollo de Vitest.
  - `effect <=3.22.0` (HIGH, ReDoS en `Schema.TemplateLiteral`), vía `prisma → @prisma/config`: se usa al cargar la configuración local de la CLI, sin entrada externa.
- **Corrección:** actualizar `vitest` a `>=4.1.12` en una rama aparte; actualizar Prisma cuando dependa de `effect >=3.22.1`. Habilitar Dependabot alerts y security updates (hoy deshabilitados).

**Seguimiento del 2026-12-26 (H-03).** El texto anterior conserva el resultado original de esta auditoría. Una auditoría posterior encontró 11 avisos; con estos cambios quedan 2, sin críticos.

- **Resueltos:** los de `vitest` y `@vitest/mocker`, con Vitest 4.1.12, y los de `tinypool`, que Vitest 4 ya no usa.
- **También actualizados:** `cross-spawn` a 7.1.2 (3 avisos) y `minimatch` a 11.0.10 (1 aviso), posteriores a esta auditoría.
- **Abiertos y aceptados temporalmente:** `effect` 3.20.0 (GHSA-7589-6fvf-x4pw) y `mysql2` 3.24.4 (GHSA-f763-mv98-7rv9), los dos HIGH. Prisma 7.10.1 fija esas versiones y la API compilada no los carga.
- **Reevaluación:** las condiciones están en [H-03 del registro de deuda técnica](docs/product/technical-debt.md#h-03-avisos-de-seguridad-en-dependencias).
- **Pendiente:** habilitar Dependabot alerts y security updates no formó parte de este cambio.

### RV-SEC-10 — Cadena de suministro de CI mejorable

- **Severidad:** INFO
- **Estado:** Confirmado (`.github/workflows/ci.yml`, API de GitHub).
- **Detalle:**
  - Acciones fijadas por etiqueta (`@v4`), no por SHA; el repositorio permite cualquier acción (`allowed_actions: all`).
  - No hay code scanning ni dependency review.
  - El ruleset de `main` exige PR, el check "Quality Checks" y squash, pero 0 aprobaciones (razonable con un solo desarrollador).
- **Bien:** `permissions: contents: read` en el workflow, `default_workflow_permissions: read`, sin `pull_request_target`, sin secretos usados en CI, secret scanning y push protection activos.
- **Corrección:** fijar acciones por SHA, restringir las acciones permitidas, agregar CodeQL y `dependency-review-action`.

### RV-SEC-11 — Tokens OBS guardados en claro

- **Severidad:** INFO
- **Estado:** Confirmado; es una decisión de diseño documentada.
- **Archivo:** `apps/api/prisma/schema.prisma:200`.
- **Impacto:** con acceso de lectura a la base, se obtienen los enlaces de OBS. Solo permiten leer el equipo publicado y las medallas, que son datos ya públicos en el stream.
- **Corrección opcional:** cifrar `obsPublicId` en reposo con una clave de aplicación, o mostrar el enlace una sola vez y guardar solo el hash, como con las invitaciones.

### RV-SEC-12 — Higiene de sesiones

- **Severidad:** INFO
- **Estado:** Confirmado por código.
- **Detalle:**
  - Las sesiones vencidas o revocadas nunca se borran.
  - No hay "cerrar todas las sesiones".
  - La cookie no usa el prefijo `__Host-`.
  - La duración es fija en 7 días, sin renovación deslizante.
- **Corrección:** tarea periódica de limpieza; endpoint para revocar todas las sesiones del usuario; renombrar la cookie a `__Host-runvista_session` en producción.

### RV-SEC-13 — Privacidad de creadores y espectadores

- **Severidad:** INFO
- **Estado:** Confirmado por código.
- **Detalle:**
  - No existe borrado de cuenta ni exportación de datos.
  - El overlay público y el panel cargan sprites desde `raw.githubusercontent.com`, lo que expone la IP del equipo de OBS a un tercero.
  - Los tokens de `/obs/:token` e `/invite/:token` viajan en la ruta, así que pueden quedar en los logs del hosting de la SPA. La API ya los oculta en sus propios logs.
  - El token de invitación se guarda en `sessionStorage` solo durante el login.
- **Corrección:** definir política de retención y borrado; servir los sprites desde el propio dominio o un CDN propio; configurar el hosting para no registrar esas rutas.

### RV-SEC-14 — Infraestructura de producción no definida en el repositorio

- **Severidad:** INFO
- **Estado:** Requiere validación adicional.
- **Pendiente de verificar en el entorno real:**
  - TLS y redirección a HTTPS.
  - Reverse proxy con mismo origen para SPA y API.
  - `trustProxy` y timeouts de SSE.
  - `NODE_ENV=production` y `FRONTEND_ORIGIN` HTTPS (la API se niega a arrancar si faltan; es un control bueno).
  - Usuario de base de datos con privilegios mínimos (el `compose.yaml` de desarrollo usa el superusuario de la imagen), base no expuesta a internet.
  - Backups probados y restauración, monitoreo de `5xx` y `503`, alertas, plan de respuesta a incidentes.
  - Migraciones pendientes de aplicar: `20261128150000_add_run_badges_and_level_cap_increase` y `20261129120000_add_run_invitations`.

## Controles correctamente implementados

- **Autorización centralizada:** `requireRunAction` (`run-access.ts`) con matriz dueño/colaborador. Overlays, configuración, edición y borrado del run filtran por `ownerId` en la propia consulta. Se verificó en cada uno de los 36 endpoints.
- **Sin IDOR entre partidas:** todo acceso a Pokémon, medallas, overlays e invitaciones filtra por `id + runId` y por el rol del actor. Un recurso ajeno y uno inexistente responden igual (`404`).
- **Escrituras en transacción:** el permiso se comprueba dentro de la misma transacción que la escritura, lo que evita carreras con la revocación.
- **Validación de entrada estricta:** Zod `strictObject` en todos los cuerpos y parámetros (sin mass assignment); UUID en los parámetros; listas blancas de juegos, medallas, especies y Poké Balls.
- **Layout de overlays a prueba de inyección:** claves permitidas, colores `#RRGGBB`, rangos numéricos y fuentes de un catálogo, validados en el paquete compartido por API y web. Sin propiedades desconocidas (incluido `__proto__`).
- **Sin SQL crudo:** todo pasa por Prisma.
- **Sin XSS conocido:** React escapa todo el contenido del usuario. No hay `dangerouslySetInnerHTML`, `innerHTML`, `eval` ni `localStorage`.
- **Sesiones robustas:** 256 bits, solo el hash en la base, expiración y revocación en el servidor, cookie HttpOnly + SameSite=Lax + Secure en HTTPS.
- **OAuth correcto:** `state` de 256 bits en cookie firmada con HMAC, comparación en tiempo constante, un solo uso, sin scopes adicionales. Se verifica que el `user_id` del token coincida con el usuario. Los tokens de Twitch no se persisten ni se registran. La redirección es fija (`FRONTEND_ORIGIN/app`), sin parámetros de retorno, así que no hay open redirect.
- **CSRF con doble capa:** SameSite=Lax y verificación de `Origin` exacto (ver RV-SEC-04).
- **Overlays públicos con alcance mínimo:** solo layout, equipo publicado y medallas, sin IDs internos ni datos del dueño. El token es de 256 bits, se puede revocar y renovar, y al hacerlo cierra los streams abiertos.
- **SSE defensivo:** validación de acceso antes y después de suscribirse, límite de búfer de 64 KB, heartbeat, cierre al revocar, al borrar la partida o al quitar al colaborador.
- **Invitaciones:** un solo uso con consumo atómico, 7 días, revocables, respuesta uniforme ante token inválido, `no-store`, redactadas en los logs.
- **Logs:** se ocultan cookies, `authorization`, `set-cookie` y las rutas con tokens (`/api/obs/overlays/*`, `/api/invitations/*`).
- **Arranque seguro:** en producción la API exige `FRONTEND_ORIGIN` HTTPS no local y `TWITCH_REDIRECT_URI` HTTPS.
- **Límite de cuerpo:** 1 MB (verificado: `413`).
- **Repositorio:** `.env` ignorado y nunca versionado; secret scanning y push protection activos; `main` protegida por ruleset con check obligatorio.

## Plan de remediación

### P0 — Bloqueantes de producción

1. **Disponibilidad ante abuso** (RV-SEC-01, RV-SEC-02, RV-SEC-03), en un solo cambio:
   - `state` de OAuth sin estado en el servidor (cookie firmada con expiración).
   - Rate limiting por IP y por usuario, con `trustProxy` configurado.
   - Cupos de conexiones SSE por usuario y por token, además de los globales.
   - Cuotas de partidas, Pokémon y overlays por usuario.
2. **Confirmar RV-SEC-07** (contraseña de ejemplo) y rotar si correspondiera.

### P1 — Alta prioridad

3. Verificación de `Origin` independiente de la ruta (RV-SEC-04).
4. Manejador de errores con mensaje genérico para `5xx` (RV-SEC-05).
5. Headers de seguridad en el proxy y en la API (RV-SEC-06).
6. Completar las verificaciones de infraestructura de RV-SEC-14 antes del primer despliegue.

### P2 — Mejoras de seguridad

7. Actualizar `vitest` y habilitar Dependabot alerts y security updates (RV-SEC-09).
8. Fijar acciones por SHA, CodeQL y dependency review (RV-SEC-10).
9. Política de retención y borrado de cuenta; sprites servidos desde el propio dominio (RV-SEC-13).

### P3 — Hardening

10. Limpieza de sesiones, "cerrar todas las sesiones", prefijo `__Host-` (RV-SEC-12).
11. Cifrado o hash de los tokens OBS (RV-SEC-11).
12. Estado compartido para escalar horizontalmente (RV-SEC-08).

## Checklist de producción

- [ ] Login resistente a inundación: 2000 llamadas a `/api/auth/twitch/login` no bloquean un login válido.
- [ ] Rate limiting activo en login, callback, invitaciones, escrituras y endpoints públicos de OBS.
- [ ] Cupo de conexiones SSE por usuario y por token; un usuario no puede agotar el cupo global.
- [ ] Cuotas de partidas, Pokémon y overlays por usuario.
- [ ] `trustProxy` configurado según el proxy real.
- [ ] `Origin` exigido en toda escritura bajo `/api/`, incluidas rutas codificadas.
- [ ] Errores `5xx` sin detalles internos.
- [ ] HTTPS obligatorio, HSTS, CSP con `frame-ancestors 'none'`, `nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy`.
- [ ] SPA y API servidas desde el mismo origen.
- [ ] `NODE_ENV=production`, `FRONTEND_ORIGIN` y `TWITCH_REDIRECT_URI` con HTTPS.
- [ ] Secreto de Twitch y credenciales de base de datos de producción solo en el gestor de secretos del hosting.
- [x] Contraseña del `.env.example` confirmada como de ejemplo (RV-SEC-07).
- [ ] Usuario de base de datos con privilegios mínimos; PostgreSQL sin exposición pública.
- [ ] Migraciones pendientes aplicadas con `prisma migrate deploy`.
- [ ] Backups automáticos y una restauración probada.
- [ ] Monitoreo y alertas de `5xx`, `503` de SSE y uso de conexiones.
- [ ] Una sola instancia de API, o estado compartido implementado.
- [ ] Logs del hosting sin las rutas `/obs/*` ni `/invite/*`.
- [ ] Dependabot alerts habilitado.

## Verificaciones realizadas

| Verificación                                                | Resultado                                                                                        |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Revisión de las 36 rutas de la API y sus servicios          | Sin fallas de autorización                                                                       |
| Agotamiento del `state` de OAuth (`app.inject`, local)      | Confirmado: `500` en la llamada 1001                                                             |
| Fuga de mensaje en `500` (`app.inject`, local)              | Confirmado                                                                                       |
| Bypass de `Origin` con `%72`/`%61` (`app.inject`, local)    | Confirmado: `201` sin `Origin`                                                                   |
| Headers de seguridad de la API                              | Ausentes                                                                                         |
| Límite de cuerpo                                            | `413` con 1.1 MB                                                                                 |
| Búsqueda de SQL crudo                                       | Ninguno                                                                                          |
| Patrones de XSS y almacenamiento en el frontend             | Ninguno                                                                                          |
| Secretos en el árbol y en el historial de Git               | Ninguno real detectado; RV-SEC-07 cerrado                                                        |
| `pnpm audit` (prod y completo)                              | 6 avisos, ninguno explotable en runtime                                                          |
| Configuración de GitHub (ruleset, Actions, secret scanning) | Leída por API, sin cambios                                                                       |
| Suite de tests del proyecto                                 | 1089 tests en verde en la última ejecución (2026-11-29); no se volvió a correr en esta auditoría |

Las verificaciones dinámicas se hicieron con la app en memoria y servicios simulados: sin red, sin base de datos y sin tocar el código del proyecto.

## Veredicto final

**CONDITIONAL GO.**

No se encontraron fallas de confidencialidad ni de integridad. La autorización por partida y por objeto es correcta y consistente, los overlays públicos no exponen datos privados ni permiten escribir, y no hay inyección ni XSS conocidos. Esto está respaldado por la revisión de cada endpoint y por las pruebas existentes.

Sin embargo, para una **plataforma pública** no se recomienda el despliegue hasta completar el P0. Hoy un actor anónimo puede impedir todos los inicios de sesión con unas 100 solicitudes por minuto (RV-SEC-02, confirmado). Un usuario con cuenta gratuita puede dejar sin overlays a todos los streamers (RV-SEC-01). Además, la infraestructura de producción no está en el repositorio, así que sus controles (RV-SEC-14) deben verificarse en el entorno real antes de abrir el acceso.

Un despliegue privado o con acceso restringido (beta cerrada) es aceptable antes del P0, siempre que se cumplan los puntos de infraestructura del checklist.
