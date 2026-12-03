# 0007. Despliegue distribuido con presupuesto cero

- **Estado:** aceptada
- **Fecha:** 2026-12-02

## Contexto

El despliegue de [ADR 0006](0006-despliegue-compose-caddy.md) necesita un servidor propio.
El objetivo ahora es producción con costo USD 0 mensual usando planes gratuitos:
Netlify para el frontend, Northflank Developer Sandbox para la API (0,2 vCPU, 512 MB, una
instancia, Buildpack) y Neon Free (PostgreSQL 17) para la base.

Hasta ahora la API asumía **un solo origen** (Caddy servía la SPA y hacía proxy de `/api`):
no tenía CORS y el frontend usaba rutas relativas.

## Decisión

- **Frontend y API en subdominios del mismo sitio** (`runvista.` y `api.runvista.`
  `sebamoccagatta.com`). Así la cookie de sesión sigue siendo host-only y `SameSite=Lax`:
  no hace falta `SameSite=None` ni compartir la cookie con `Domain=`.
- **CORS propio, sin dependencias** (`src/security/cors.ts`): lista exacta de orígenes,
  credenciales habilitadas, `Vary: Origin`, preflight de origen desconocido → 403. Los
  headers se fijan en la respuesta cruda para que también lleguen al SSE (`hijack`).
  La protección CSRF por `Origin` no cambia.
- **URL de API configurable en build** (`VITE_API_URL`). Sin la variable, las rutas quedan
  relativas: el desarrollo con el proxy de Vite y el despliegue Docker no cambian.
- **Buildpack de Heroku** en Northflank con `heroku-build` (solo API) y `Procfile`. El
  `Dockerfile` existente se conserva para el despliegue Compose.
- **Pool chico para Neon** (5 conexiones, ociosas cerradas a los 10 s) y ninguna consulta
  periódica, para permitir el scale-to-zero.
- **Migraciones manuales** con el rol dueño y la URL directa; la API corre con un rol
  restringido sin permisos de DDL.

## Consecuencias

- Los deploy previews de Netlify (`*.netlify.app`) no pueden iniciar sesión.
- La API sigue siendo de **una sola instancia**: eventos, rate limit y cupos viven en
  memoria.
- `TRUST_PROXY=1` debe confirmarse contra el ingress real de Northflank
  (`infra/northflank/verify-proxy.sh`).
- Cambiar el dominio de la API exige cambiar a la vez `VITE_API_URL` y `connect-src` de la
  CSP en `netlify.toml`.
- Detalle operativo: [deployment-distributed.md](../architecture/deployment-distributed.md).
