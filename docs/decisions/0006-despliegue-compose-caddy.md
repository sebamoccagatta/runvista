# 0006. Despliegue con Docker Compose y Caddy

- **Estado:** aceptada
- **Fecha:** 2026-12-01

## Contexto

Runvista necesita su primer despliegue en producción en Oracle Cloud Always Free (Ampere A1
ARM64, Ubuntu 24.04, 2 OCPU, 12 GB). El stack debe ser reproducible, portable y sin servicios
pagos. La API ya asume un único origen para SPA y API (sin CORS), `TRUST_PROXY` obligatorio
detrás de un proxy y SSE sin buffering (ver [0005](0005-limites-de-abuso-y-disponibilidad.md) y
[SECURITY_AUDIT.md](../../SECURITY_AUDIT.md), RV-SEC-14).

## Decisión

- **Docker Compose** en un único host, con un Dockerfile multistage (`base` → `deps` → `build` →
  `api` / `migrate` / `web`). Las imágenes son multi-arquitectura (`linux/arm64` y
  `linux/amd64`): solo se usan imágenes base con esas variantes y no hay binarios compilados a
  mano.
- **Caddy** como único punto de entrada: sirve la SPA, hace proxy de `/api` (SSE con
  `flush_interval -1`) y gestiona HTTPS automático. Mismo origen para SPA y API, por lo que no
  hace falta CORS.
- **Red `backend` con `internal: true`** para PostgreSQL. Solo Caddy publica puertos. La API
  sale a Internet únicamente por la red `edge`.
- **Migraciones con un contenedor one-shot** (`migrate`) que corre antes de reemplazar la API. Si
  falla, el despliegue se detiene y la versión anterior sigue activa.
- **Rol de aplicación con DML únicamente** para la API; el dueño del esquema solo lo usan
  migraciones y backups.
- **Backups con `pg_dump` custom** verificados con `pg_restore --list` y checksum, con retención
  configurable. Restauración con `restore.sh`, que exige `--confirm` y guarda un backup previo.
- **Scripts de operación en Bash** (`deploy.sh`, `backup.sh`, `restore.sh`), sin dependencias
  nuevas en el repositorio.

## Alternativas descartadas

- **Kubernetes / k3s:** resuelve escalado que aún no existe, a costo de operación. La API tiene
  estado en memoria (RV-SEC-08), así que escalar horizontalmente no es posible todavía.
- **Nginx + certbot:** igual de válido, pero Caddy trae HTTPS automático y configuración más
  corta para SSE. Se eligió Caddy por eso.
- **Backups con base gestionada (servicio pago):** descartado por el requisito de cero costo.
- **Imágenes con `pnpm install` en runtime:** más lento y sin reproducibilidad. El runtime
  copia solo `node_modules` de producción generado con `pnpm deploy --prod`.

## Consecuencias

- Una sola instancia de API: sigue vigente RV-SEC-08.
- El rollback de código no revierte el esquema. La regla es expand/contract para migraciones
  (ver [deployment.md](../architecture/deployment.md#rollback)).
- Los backups deben copiarse fuera del servidor; sin eso, la pérdida de la instancia es pérdida
  de datos.

## Validación

Verificado en local (`RUNVISTA_DOMAIN=runvista.localhost`, puerto HTTPS 8443):

- Build de imágenes `api`, `migrate` y `web`; `pnpm build`, 1156 tests y lint.
- `deploy.sh` completo: Postgres healthy, migraciones (13, sin pendientes), API healthy, Caddy y
  health externo OK.
- Caddy: health por `/api/health`, SPA con fallback en `/app` y `/obs/:token`, assets con cache
  inmutable, CSP/HSTS/nosniff/no-referrer presentes, login de Twitch redirige con cookie de estado.
- Persistencia: datos sembrados, backup verificado, `down -v`, reconstrucción y `restore.sh`
  recupera las filas. El rol de la API no puede crear tablas (`permission denied for schema public`).
- Rollback: `deploy.sh test2` y luego `deploy.sh rollback test`, con historial registrado.
- Puertos: Postgres y la API no publican nada en el host.
- Logs sin secretos: requests con valores canario en `code`, `state`, `error_description`, query
  genérico, tokens OBS e invitación, `Cookie`, `Authorization`, `Referer`, la cookie de estado de
  OAuth y un `502` forzado. Ningún canario aparece en los logs de Caddy (acceso y errores).
- Caddy queda `healthy`: el healthcheck usa `127.0.0.1` (en Alpine `localhost` resuelve a `::1`).

Pendiente: validación en Oracle Cloud (ARM64 real, DNS, certificado de Let's Encrypt, SSE con un
overlay real y OAuth de Twitch con credenciales reales).
