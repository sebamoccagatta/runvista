# Despliegue distribuido (Netlify + Northflank + Neon)

Despliegue de producción con costo USD 0 mensual. Decisión en
[ADR 0007](../decisions/0007-despliegue-distribuido.md). El despliegue con Docker Compose
y Caddy en un solo servidor ([deployment.md](deployment.md)) sigue funcionando y no cambia.

```text
Navegador / OBS
   │
   ├── https://runvista.sebamoccagatta.com ──► Netlify (SPA estática, apps/web)
   │
   └── https://api.runvista.sebamoccagatta.com ──► Northflank ingress ──► API (Fastify, :3211)
                                                                             │ TLS
                                                                             ▼
                                                            Neon Free (PostgreSQL 17, pooler)
```

| Pieza    | Servicio                            | Rama   | Qué compila                                 |
| -------- | ----------------------------------- | ------ | ------------------------------------------- |
| Frontend | Netlify                             | `main` | `pnpm run build:web` → `apps/web/dist`      |
| Backend  | Northflank Developer Sandbox        | `main` | Buildpack → `pnpm run build:api` (Procfile) |
| Base     | Neon Free, PostgreSQL 17, US region | —      | Migraciones manuales con el rol dueño       |

## Configuración de Northflank

Servicio **combinado** (build + deploy) desde el repositorio de GitHub.

| Campo                  | Valor                                                                    |
| ---------------------- | ------------------------------------------------------------------------ |
| Rama                   | `main`                                                                   |
| Tipo de build          | Buildpack                                                                |
| Builder (stack)        | `heroku/builder:24` (ver nota)                                           |
| Build context          | `/` (raíz del monorepo; hace falta para el workspace de pnpm)            |
| Build arguments        | **Ninguno.** No pasar secretos ni `NODE_ENV` al build                    |
| Comando / entrypoint   | Sin override: lo define `Procfile` (`web: node apps/api/dist/server.js`) |
| Región / plan          | US Central, 0,2 vCPU, 512 MB, 1 instancia                                |
| Puerto                 | `3211`, HTTP, público                                                    |
| Dominio                | `api.runvista.sebamoccagatta.com`                                        |
| Health check           | HTTP `GET /api/health`, puerto 3211 (readiness y liveness)               |
| Health check (tiempos) | Delay inicial 10 s, intervalo 30 s, timeout 5 s, 3 fallas                |

**Cómo compila el buildpack.** El buildpack de Node.js de Heroku detecta pnpm por
`pnpm-lock.yaml`, instala la versión exacta de `packageManager` con Corepack, toma Node de
`engines.node` (`>=22 <23` → último 22.x) y ejecuta el script `heroku-build` en lugar de
`build`. `heroku-build` corre `build:api`: paquetes compartidos (`@runvista/pokemon`,
`@runvista/overlay-engine`) → `prisma generate` → `tsc`. El frontend no se compila.

**Comando de arranque.** El `Procfile` es la vía preferida: `node` recibe `SIGTERM`
directamente y cierra los canales SSE antes de salir. Si el builder no procesara el
`Procfile`, el buildpack usa el script `start` raíz (`node apps/api/dist/server.js`), que
lleva al mismo proceso.

**Verificado sin credenciales** (copia limpia del repositorio, sin `.env`):
`pnpm install --frozen-lockfile` → `pnpm run heroku-build` compila sin `DATABASE_URL` ni
secretos de Twitch y no compila el frontend. Después de podar las devDependencies
(`pnpm install --prod`), `pnpm start` arranca en modo producción y se conecta a
PostgreSQL; sin variables falla con `DATABASE_URL is required`.

**No usar `NODE_ENV=production` como build argument**: pnpm omitiría las devDependencies
(Prisma CLI, TypeScript) y el build fallaría. En Northflank las variables de runtime no
llegan al build salvo que se marquen como build arguments: dejarlas solo en runtime.

> Nota: el default de Northflank es `heroku/builder:26`. Se recomienda fijar
> `heroku/builder:24` (Ubuntu 24.04) para no depender de cambios del default. El build con
> buildpack no se pudo ejecutar localmente: validar el primer build en Northflank.

### Variables de runtime

| Variable               | Valor                                                                                    | Secreto |
| ---------------------- | ---------------------------------------------------------------------------------------- | ------- |
| `NODE_ENV`             | `production`                                                                             | No      |
| `HOST`                 | `0.0.0.0`                                                                                | No      |
| `PORT`                 | `3211`                                                                                   | No      |
| `FRONTEND_ORIGIN`      | `https://runvista.sebamoccagatta.com`                                                    | No      |
| `TWITCH_REDIRECT_URI`  | `https://api.runvista.sebamoccagatta.com/api/auth/twitch/callback`                       | No      |
| `TRUST_PROXY`          | `1` (confirmar con [la verificación](#verificación-de-trust_proxy))                      | No      |
| `DATABASE_URL`         | URL **pooled** de Neon con el rol `runvista_api`                                         | **Sí**  |
| `TWITCH_CLIENT_ID`     | Client ID de la app de Twitch                                                            | Sí      |
| `TWITCH_CLIENT_SECRET` | Client secret de la app de Twitch                                                        | **Sí**  |
| `DATABASE_POOL_MAX`    | Opcional. Default `5`                                                                    | No      |
| `RUN_WRITES_PAUSED`    | Opcional. `true` pausa las escrituras; default `false` ([detalle](#pausa-de-escrituras)) | No      |

Los secretos van en un **secret group** de Northflank con alcance de runtime, nunca como
build argument ni en el repositorio. `DATABASE_URL` debe ser la del host `-pooler` de Neon
con `sslmode=require` y el usuario `runvista_api`. **La URL del rol `runvista_owner` nunca
se carga en Northflank.**

`TWITCH_REDIRECT_URI` tiene que estar registrada en la consola de Twitch exactamente así
(host de la API, no del frontend): el callback lo recibe la API, que crea la sesión y
redirige a `FRONTEND_ORIGIN/app`.

## Configuración de Netlify

Todo está en [`netlify.toml`](../../netlify.toml); en la UI solo se importa el repositorio.

| Campo              | Valor                                                            |
| ------------------ | ---------------------------------------------------------------- |
| Rama de producción | `main`                                                           |
| Base directory     | vacío (raíz del monorepo)                                        |
| Build command      | `pnpm run build:web` (desde `netlify.toml`)                      |
| Publish directory  | `apps/web/dist` (desde `netlify.toml`)                           |
| Node               | `NODE_VERSION=22` (desde `netlify.toml`)                         |
| `VITE_API_URL`     | `https://api.runvista.sebamoccagatta.com` (desde `netlify.toml`) |
| Dominio            | `runvista.sebamoccagatta.com`, HTTPS forzado                     |
| Deploy previews    | Desactivar (ver abajo)                                           |

- **SPA fallback:** `/* → /index.html 200`. Los archivos existentes se sirven primero.
- **Headers:** los mismos de Caddy (`docs/architecture/security-headers.md`) con la API
  agregada a `connect-src`. Si cambia el dominio de la API, cambiar **a la vez**
  `VITE_API_URL` y `connect-src`.
- **`ignore`:** Netlify omite el build si el commit no toca el frontend ni los paquetes.
- **Deploy previews / branch deploys:** sus dominios (`*.netlify.app`) no están en
  `FRONTEND_ORIGIN` y son otro sitio para las cookies, así que no pueden iniciar sesión ni
  escribir. Desactivarlos, o usarlos solo para revisar diseño sin sesión.
- `VITE_API_URL` es público (queda en el bundle). Netlify no recibe ningún secreto.

## Seguridad cross-origin

`runvista.sebamoccagatta.com` y `api.runvista.sebamoccagatta.com` son **orígenes
distintos** pero el **mismo sitio** (mismo dominio registrable). De eso depende el diseño:

| Tema              | Comportamiento                                                                                                                                                                                               |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| CORS              | `src/security/cors.ts`. Solo `FRONTEND_ORIGIN`, comparación exacta, con `Access-Control-Allow-Credentials: true` y `Vary: Origin`. Nunca `*`. Preflight de origen desconocido → 403.                         |
| Cookies de sesión | Host-only en `api.…`, `HttpOnly`, `Secure`, `SameSite=Lax`. Como el frontend es del mismo sitio, `fetch(..., { credentials: 'include' })` las envía. No hace falta `SameSite=None` ni `Domain=`.             |
| CSRF              | Sin cambios: toda escritura exige un `Origin` exacto de la lista (hook de `app.ts`), además de `SameSite=Lax`. CORS no relaja esta regla.                                                                    |
| OAuth             | El botón navega a `${VITE_API_URL}/api/auth/twitch/login` (navegación top-level, primera parte). La cookie de `state` firmada vive en la API, el callback llega a la API y redirige a `FRONTEND_ORIGIN/app`. |
| fetch             | Todas las llamadas usan `apiUrl()` (`apps/web/src/config/api-url.ts`) con `credentials: 'include'`, salvo el overlay público de OBS (`credentials: 'omit'`).                                                 |
| EventSource       | Canal de la partida: `withCredentials: true` (si no, no viaja la cookie a otro origen). Overlay de OBS: sin credenciales, el token de la URL es la única credencial.                                         |
| SSE + CORS        | El SSE toma la respuesta con `reply.hijack()` y no pasa por `onSend`: los headers CORS se fijan en `reply.raw` en `onRequest`, y Node los combina con `writeHead`. Cubierto en `cors.test.ts`.               |
| CSP de la SPA     | `connect-src 'self' https://api.runvista.sebamoccagatta.com`. `form-action 'self'` sigue valiendo: el login es un enlace, no un formulario.                                                                  |
| Headers de la API | Sin cambios (`nosniff`, `DENY`, CSP `default-src 'none'`, `no-store`, HSTS en producción). También van en respuestas cross-origin.                                                                           |
| Errores legibles  | CORS corre antes del rate limit: un 429 o 403 lleva los headers y el frontend puede mostrar el motivo.                                                                                                       |

## Verificación de `TRUST_PROXY`

La API cuenta límites y cupos SSE por IP. Con `TRUST_PROXY=1` toma como IP del cliente la
última entrada de `X-Forwarded-For` (la que agrega el ingress) e ignora todo lo que el
cliente haya puesto antes, además de `X-Real-IP` y `Forwarded`. Cubierto por
`src/security/rate-limit.test.ts`.

Lo que las pruebas **no** pueden confirmar es cuántos saltos hay realmente en Northflank.
Después del primer deploy:

```bash
infra/northflank/verify-proxy.sh https://api.runvista.sebamoccagatta.com
```

1. Debe aparecer un 429 aunque cada solicitud falsifique una IP distinta. Si no aparece,
   `TRUST_PROXY` está de más (un cliente elige su IP): bajarlo.
2. Antes de un minuto, desde **otra red** (datos del celular), abrir
   `https://api.runvista.sebamoccagatta.com/api/auth/twitch/login`: debe redirigir a Twitch.
   Si responde 429, todos comparten la IP de un proxy interno: `TRUST_PROXY` está de menos
   (subirlo en 1 y repetir ambos pasos).

## SSE (OBS y colaboradores)

- OBS carga `https://runvista.sebamoccagatta.com/obs/<token>` (Netlify) y la página abre
  el canal directamente contra la API. Reconecta indefinidamente cada 10 s y revalida el
  enlace en cada error.
- El canal de la partida (dueño y colaboradores) deja que el navegador reconecte solo
  ante cortes de red (`retry: 10000`). Si la respuesta fue un error HTTP (EventSource queda
  `CLOSED` y no expone el código), consulta `GET /api/runs/:id` con la sesión:
  - `401` (sesión vencida): deja de reintentar.
  - `403`/`404` (acceso perdido o partida borrada): deja de reintentar y avisa a la página.
  - Otro código o error de red (deploy, `502`, `503`, `429`): reintenta con backoff
    exponencial y jitter de ±20 % (5 s, 10 s, 20 s, 40 s, 60 s…), hasta 8 intentos
    (≈ 5 min). Una reconexión exitosa reinicia el contador y refresca los datos.
- Heartbeat cada 25 s (comentario SSE, sin consultar la base), por debajo del timeout de
  inactividad habitual de un ingress. En un deploy la API cierra los canales con
  `server-shutdown` y los clientes reconectan contra la instancia nueva.
- Límites sin cambios (`overlay-stream.config.ts`): 30 conexiones por IP, 5 por overlay,
  10 por usuario, 20/30 por partida y 500 totales por tipo, buffer máximo 64 KiB por
  conexión. Con 512 MB alcanzan de sobra para una instancia.
- Estado en memoria de una sola instancia: el servicio **no debe escalar a más de una
  instancia** (eventos, rate limit y cupos no se comparten).

## Neon Free y el pool de conexiones

- `src/db/pool-settings.ts`: `max=5`, conexiones ociosas cerradas a los 10 s y 15 s de
  espera para conectar (cubre el arranque tras un scale-to-zero). Ajustables con
  `DATABASE_POOL_MAX`, `DATABASE_POOL_IDLE_TIMEOUT_MS` y
  `DATABASE_POOL_CONNECTION_TIMEOUT_MS`.
- La API **no hace consultas periódicas**: ni el health check (`/api/health` no toca la
  base) ni los heartbeats SSE. Sin tráfico real, el compute de Neon puede suspenderse.
  No configurar un health check que consulte la base.
- Compatible con el pooler de Neon (PgBouncer en modo transacción): el adaptador
  `@prisma/adapter-pg` no cachea prepared statements con nombre.
- El primer request después de una suspensión tarda lo que tarde Neon en despertar.
- Recuperación: si Neon corta conexiones ociosas, el adaptador escucha el evento `error`
  del pool (no tumba el proceso) y `pg` descarta esos clientes; la consulta siguiente abre
  una conexión nueva y despierta el compute. Una consulta en vuelo durante el corte falla
  una vez (`5xx` genérico). Si Neon no responde al arrancar, la API sale con código 1 y
  Northflank la reinicia.

## Secretos

- Build de Netlify: solo `VITE_API_URL` (público).
- Build de Northflank: sin variables. `prisma generate` no necesita `DATABASE_URL`.
- Runtime de Northflank: secretos en un secret group. Logs: la API redacta cookies,
  `Authorization`, `Set-Cookie`, tokens de OBS e invitación y el query de OAuth (404
  genérico sin URL).
- Git: `.env` y `.env.*` ignorados; ningún archivo del repositorio contiene credenciales.
- `runvista_owner` solo se usa desde una máquina de confianza para migraciones y backups.

## Migraciones

Forward-only, con el patrón **expandir → desplegar → contraer**, porque Netlify y
Northflank despliegan `main` a la vez y por separado:

1. La migración nueva debe ser compatible con el código que está corriendo (agregar
   columnas nullable o con default, tablas nuevas; nunca renombrar ni borrar en el mismo
   paso).
2. Crear un punto de restauración en Neon: **branch** desde `main` llamado
   `pre-<migración>` (instantáneo, entra en el plan Free).
3. Aplicar desde una máquina de confianza, con la URL **directa** (sin `-pooler`) del rol
   dueño, que solo vive en esa sesión de terminal:

   ```powershell
   $env:DATABASE_URL = "<URL directa de runvista_owner>"
   pnpm --filter @runvista/api run db:status
   pnpm --filter @runvista/api run db:deploy
   Remove-Item Env:DATABASE_URL
   ```

4. Merge a `main`: se despliegan API y frontend.
5. En un release posterior, una migración de "contracción" elimina lo viejo.

`prisma migrate deploy` usa advisory locks: por eso la URL directa y no la del pooler.
**Obligatorio después de cada migración y antes de habilitar escrituras:** ejecutar
`restore-writes.sql` y `verify-normal.sql` como se indica abajo. El primero fija los permisos de
`runvista_api`; el segundo solo los comprueba. Una tabla nueva tiene que estar en la matriz de
[`permissions.sql`](../../infra/postgres/permissions.sql).

> Vale desde el lanzamiento del MVP. Hasta entonces producción no tiene esas tablas y el script
> falla sin cambiar nada.

## Pausa de escrituras

Decisiones y permisos en el [ADR 0011](../decisions/0011-pausa-y-recuperacion.md); cuándo usarla, en
el [plan de lanzamiento](../product/mvp-release-plan.md#recuperación).

- **En la API:** `RUN_WRITES_PAUSED=true` y reiniciar. Rige cuando se cierra la instancia anterior.
- **En la base:** desde una máquina de confianza y la raíz del repositorio, con la URL **directa** del
  rol dueño. Los archivos van siempre juntos, en una sola ejecución de `psql`.

```powershell
$env:PGURL = "<URL directa de runvista_owner>"
```

```powershell
docker run --rm -it -e PGURL -w /sql -v "${PWD}/infra/postgres:/sql:ro" postgres:17 bash
```

Dentro del contenedor, para pausar:

```bash
psql "$PGURL" -v ON_ERROR_STOP=1 -f permissions.sql -f pause-writes.sql -f confirm-pause.sql
```

Solo `PAUSE EFFECTIVE` confirma la pausa. Para reanudar, con la API anterior ya detenida:

```bash
psql "$PGURL" -v ON_ERROR_STOP=1 -c "SET runvista.previous_api = 'stopped'" \
  -f permissions.sql -f restore-writes.sql -f verify-normal.sql
```

Para comprobar los permisos normales sin cambiar nada, en cualquier momento:

```bash
psql "$PGURL" -v ON_ERROR_STOP=1 -f permissions.sql -f verify-normal.sql
```

No agregar `--single-transaction`: `confirm-pause.sql` se niega a responder. Al terminar, salir y ejecutar `Remove-Item Env:PGURL`.

Las opciones (`publishing`, `drain_seconds`, `terminate`) se agregan igual, con `-c`, y están
descritas en `permissions.sql`. Si se pausó con `publishing = keep`, también al confirmar.

## Backups

- **Neon (automático):** historial para point-in-time restore con la ventana del plan
  Free (corta, del orden de horas; verificar el valor vigente en la consola).
- **Branches:** antes de cada migración o cambio riesgoso (ver arriba). Borrar los viejos:
  el plan Free limita la cantidad.
- **Lógico (manual, recomendado semanal y antes de migrar):** `pg_dump` 17 con el rol
  dueño, guardado fuera del repositorio y cifrado.

  ```powershell
  docker run --rm -v "${PWD}:/backup" postgres:17 pg_dump --format=custom --no-owner --no-acl --file "/backup/runvista-$(Get-Date -Format yyyyMMdd).dump" "<URL directa de runvista_owner>"
  ```

  Restaurar sobre un branch nuevo de Neon, nunca directamente sobre `main`:
  `pg_restore --no-owner --no-acl --dbname "<URL del branch>" runvista-YYYYMMDD.dump`.

## Despliegue

1. PR → CI (format, lint, tests, build) → merge a `main`.
2. Si hay migración: aplicarla antes del merge (ver [Migraciones](#migraciones)).
3. Netlify compila y publica el frontend; Northflank compila con buildpack, espera el
   health check y reemplaza el contenedor.
4. Verificar: `GET https://api.runvista.sebamoccagatta.com/api/health` → `{"status":"ok"}`,
   iniciar sesión, abrir una partida y un overlay de OBS.

## Rollback

- **Frontend:** Netlify → Deploys → deploy anterior → _Publish deploy_ (instantáneo).
- **API:** Northflank → servicio → Builds → build anterior → desplegar ese build (o
  revertir el commit en `main`). Deshabilitar el CI automático mientras dure el incidente
  para que un push no lo pise.
- **Base:** las migraciones no se revierten automáticamente. Opciones, en orden:
  1. Migración correctiva nueva (forward).
  2. Si la migración fue expansiva, el código anterior sigue funcionando: alcanza con el
     rollback de la API.
     **Excepción:** desde que se publique el MVP Pokémon, volver a la API anterior exige pausar
     antes las escrituras ([procedimiento](../product/mvp-release-plan.md#recuperación)).
  3. Pérdida o corrupción de datos: restaurar desde el branch `pre-<migración>` o por
     point-in-time a un branch nuevo, verificarlo y promoverlo (o cambiar `DATABASE_URL`).
- Como API y frontend se despliegan por separado, cada cambio debe tolerar una versión
  anterior del otro lado durante unos minutos.
