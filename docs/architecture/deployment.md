# Despliegue de producción

Runvista se despliega como un stack de Docker Compose en un único servidor. Todo vive en
`infra/production/`. Decisiones en [ADR 0006](../decisions/0006-despliegue-compose-caddy.md).

> El despliegue de producción vigente es el distribuido (Netlify + Northflank + Neon):
> [deployment-distributed.md](deployment-distributed.md). Este documento sigue siendo válido
> para un servidor propio.

```text
Internet ──80/443──► caddy ──► /api/*  ──► api ──► postgres
                       └──────► SPA estática (apps/web)
                                 │
   red edge (con salida)  ───────┘         red backend (internal: true)
```

- **caddy** es el único servicio con puertos publicados. Sirve la SPA, hace proxy de `/api`
  (incluido SSE sin buffering) y obtiene el certificado de Let's Encrypt.
- **api** no publica puertos. Sale a Internet solo para hablar con Twitch.
- **postgres** no publica puertos y vive en una red sin salida a Internet.
- **migrate** es un contenedor de un solo uso que aplica `prisma migrate deploy`.

## Requisitos del servidor

- Linux ARM64 (Oracle Ampere A1) o AMD64, con Docker Engine y el plugin Compose v2.
- Puertos 80 y 443 abiertos (firewall del servidor y reglas de red del proveedor).
- DNS: `runvista.sebamoccagatta.com` apuntando a la IP pública.
- Credenciales de la aplicación de Twitch con la redirección
  `https://runvista.sebamoccagatta.com/api/auth/twitch/callback`.

## Instalación (primera vez)

```bash
git clone <repo> runvista && cd runvista
git checkout <rama o tag de producción>

cd infra/production
cp env.example .env
chmod 600 .env
```

Completar `.env`: generar cada contraseña con `openssl rand -hex 32` y cargar las
credenciales de Twitch. No pegar valores reales en chats ni en issues.

Los scripts necesitan el bit de ejecución (en Windows Git no lo conserva):

```bash
chmod +x scripts/*.sh infra/production/postgres/init/*.sh 2>/dev/null
```

Desplegar:

```bash
./scripts/deploy.sh
```

La primera vez no hay backup previo (la base no existe). El script construye las imágenes,
levanta PostgreSQL, aplica las migraciones, levanta la API y luego Caddy. Al final hace un
health check externo.

## Operación

| Acción             | Comando                                                            |
| ------------------ | ------------------------------------------------------------------ |
| Ver estado         | `docker compose -f compose.yaml --env-file .env ps`                |
| Logs               | `docker compose -f compose.yaml --env-file .env logs -f api caddy` |
| Backup manual      | `./scripts/backup.sh [etiqueta]`                                   |
| Actualizar         | `git pull && ./scripts/deploy.sh`                                  |
| Rollback de código | `./scripts/deploy.sh rollback <version-anterior>`                  |
| Restaurar base     | `./scripts/restore.sh <archivo.dump> --confirm`                    |

`<version>` es el commit corto (`git rev-parse --short HEAD`). Cada despliegue deja una línea
en `infra/production/.deploy-history`.

### Actualización

1. `git pull` del commit a desplegar.
2. `./scripts/deploy.sh`: hace backup previo (`pre-<version>`), construye, migra, reemplaza la
   API y luego Caddy.
3. Si una migración falla, el script se detiene antes de tocar la API: el stack anterior sigue
   sirviendo.

### Rollback

El rollback restaura el **código** (imágenes de la versión anterior). No revierte el esquema.

- Si la migración del despliegue fallido **no** es destructiva, `deploy.sh rollback <ver>`
  alcanza. Las imágenes de versiones anteriores deben seguir existentes; si no, reconstruirlas
  desde ese commit.
- Si la migración **cambió datos o borró columnas**, el rollback de código no basta: restaurar
  el backup `pre-<version>` con `restore.sh`, después `deploy.sh rollback <ver>`.

Regla para migraciones futuras: expand/contract. Agregar columnas nuevas y migrar datos en un
despliegue; borrar lo viejo en otro, cuando ya no lo usa ninguna versión desplegada.

## Backups y restauración

- `scripts/backup.sh` ejecuta `pg_dump` en formato custom comprimido, verifica el resultado con
  `pg_restore --list` y genera un `.sha256`. Retención: `BACKUP_RETENTION_DAYS` (14 por defecto).
- Ubicación: `BACKUP_DIR` (por defecto `infra/production/backups`, excluido de Git y del build).
- Programar cada noche con un timer de systemd o cron:

```bash
# crontab -e (usuario que puede ejecutar docker)
15 3 * * * cd /opt/runvista/infra/production && ./scripts/backup.sh nightly >> /var/log/runvista-backup.log 2>&1
```

- **Copiar los backups fuera del servidor.** Un backup solo en el mismo disco no protege de
  perder la instancia. Opciones sin costo: `rclone` a un bucket propio o a un volumen de
  bloque, o copia periódica a otra máquina. Pendiente de elegir (ver riesgos).
- **Restauración de prueba** (hacerla al menos una vez antes de abrir el servicio):

```bash
./scripts/restore.sh backups/runvista-<fecha>.dump --confirm
```

`restore.sh` valida el checksum, hace un backup de seguridad del estado actual (`pre-restore`),
detiene API y Caddy, restaura con `--clean --if-exists` y los vuelve a levantar.

## Logs

- Todos los servicios usan el driver `local` de Docker: rotación automática con `max-size: 10m`
  y `max-file: 5` por contenedor.
- Caddy registra en JSON, tanto el log de acceso como el de errores (p. ej. un `502` del proxy).
  En ambos oculta cookies, `Authorization`, `Referer`, `Set-Cookie` y `Location`, los tokens de
  las rutas `/obs/*`, `/invite/*`, `/api/obs/overlays/*` y `/api/invitations/*`, y el query
  string **completo** de cualquier ruta (incluye `code` y `state` del callback de OAuth). Se borra
  entero a propósito: un parámetro sensible nuevo queda cubierto sin tocar la configuración.
- La API responde a las rutas inexistentes con un 404 genérico (`Route not found`). El 404 por
  defecto de Fastify repetía la URL cruda en el cuerpo y en el log, con tokens y query incluidos.

## Variables de entorno y secretos

- Viven en `infra/production/.env` (`chmod 600`, ignorado por Git, excluido del contexto de
  build por `.dockerignore`).
- Las imágenes no contienen secretos: `.env` se inyecta en tiempo de ejecución.
- La API valida en arranque lo que exige producción: `FRONTEND_ORIGIN` y `TWITCH_REDIRECT_URI`
  HTTPS, `TRUST_PROXY` declarado (aquí `1`: Caddy) y `NODE_ENV=production`.
- Rol de base de datos con mínimos privilegios: `POSTGRES_APP_USER` solo tiene DML
  (`10-app-role.sh`). Las migraciones usan el rol dueño (`POSTGRES_OWNER_USER`).

## Validación local

Ver la sección Validación de [ADR 0006](../decisions/0006-despliegue-compose-caddy.md#validación)
para lo verificado y lo pendiente. Para repetir la validación en una máquina de desarrollo, usar
`RUNVISTA_DOMAIN=runvista.localhost` con `HTTPS_PORT=8443` y `PUBLIC_PORT_SUFFIX=:8443`
(Caddy emite un certificado interno para `*.localhost`; usar `curl -k`).
