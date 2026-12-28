# Overlays de OBS: arquitectura

Este documento describe cómo funcionan los overlays de Runvista, desde el editor hasta la fuente de navegador en OBS Studio.

## Componentes

| Pieza                             | Responsabilidad                                                             |
| --------------------------------- | --------------------------------------------------------------------------- |
| `RunOverlay` (Prisma)             | Diseño del overlay: nombre, `layout` (lienzo 1920×1080) y credenciales OBS. |
| `RunPublishedTeam` (Prisma)       | Snapshot publicado del equipo, uno por partida.                             |
| `RunBadge` (Prisma)               | Medallas obtenidas del run. Se leen en vivo, sin snapshot.                  |
| `overlayEventBus`                 | Coordina los eventos SSE en memoria, por partida.                           |
| `/api/obs/overlays/:token`        | Devuelve el diseño y el equipo publicado. Sin sesión.                       |
| `/api/obs/overlays/:token/events` | Stream SSE de cambios para ese overlay.                                     |
| `PublicObsOverlayPage`            | Página que OBS carga como fuente de navegador.                              |

## Publicación del equipo

El equipo se publica solo. Después de agregar, editar o mover un Pokémon, ya sea el dueño o un colaborador (ver [0003](../decisions/0003-colaboradores-por-run.md)), la API compara el equipo actual con el último snapshot de `RunPublishedTeam`. Si lo visible cambió, guarda un snapshot nuevo, incrementa `version` y emite `team-published`. Si no cambió, no hace nada. Ver [0002](../decisions/0002-publicacion-automatica-equipo.md).

La comparación mira lo que se dibuja: espacio, especie, forma, apodo, nivel, brillo y ball. Un fallo al publicar no afecta a la acción del usuario. `POST /api/runs/:runId/pokemon/publish` sigue disponible para forzar una publicación.

Consecuencias verificadas por pruebas de integración:

- Mientras el equipo esté vacío y nunca se haya publicado, OBS no muestra Pokémon.
- Varios overlays de una partida comparten el mismo snapshot.
- Editar un Pokémon de la caja no altera el snapshot ni sube la versión.
- Dos cambios simultáneos publican una sola vez.
- El snapshot sobrevive a reinicios y se elimina con la partida.

### Autorización y sincronización interna

Son tres pasos separados:

1. **Autorizar y guardar:** `RunPokemonService` comprueba el permiso dentro de la transacción que guarda el cambio. Si lo rechaza, no se publica nada.
2. **Sincronizar:** después de guardar, la ruta avisa al publicador con el id de la partida, sin actor ni datos del equipo. `TeamSynchronizer` lee el equipo de la base, lo compara y publica. No mira permisos: un cambio ya guardado llega a OBS aunque su autor pierda el acceso enseguida.
3. **Publicar a pedido:** `POST /pokemon/publish` usa `RunPokemonPublicationService`, que exige el permiso de quien lo pide en ese momento.

`TeamSynchronizer` no debe entregarse a ninguna ruta. Solo lo tiene el publicador automático, que se crea en `server.ts`.

### Recuperación de una publicación fallida

- Los choques de transacción se intentan hasta tres veces en el momento. Si siguen, o si el error es otro (por ejemplo, la base no responde), se reintenta en segundo plano: 8 veces en unos dos minutos, con esperas de 1 a 30 segundos.
- Cada reintento vuelve a leer el equipo dentro de su transacción: publica el estado actual, nunca el que había al fallar.
- Hay un solo reintento pendiente por partida, dos en curso a la vez y 500 partidas pendientes como máximo. Un cambio posterior que se publica bien cancela el pendiente; uno que falla lo reemplaza.
- Un equipo que no pasa la validación no se reintenta. Al agotar los reintentos se registra `Team publication abandoned` y OBS conserva el equipo anterior hasta el próximo cambio.
- **Límite:** los pendientes viven en memoria. Si la API se reinicia, se pierden y OBS queda con el equipo anterior hasta el próximo cambio. Un cierre ordenado registra qué partidas quedaron pendientes. `node dist/reconcile-teams.js` vuelve a publicar los equipos atrasados ([ADR 0011](../decisions/0011-pausa-y-recuperacion.md#publicaciones-pendientes)).
- **Límite:** un intento que ya empezó no tiene un plazo propio. Una consulta que no termina ocupa uno de los dos lugares y puede demorar la recuperación de otras partidas.

### Claves retiradas del catálogo

Un objeto o una ball guardados pueden salir del catálogo después. Al leer se tratan como "sin objeto" o "sin ball" y el resto del equipo se muestra igual; no se reescribe lo guardado. Las claves nuevas se siguen validando contra el catálogo, y un valor sin forma de clave invalida el equipo como antes.

**Límite:** esto vale para OBS. El panel web de Pokémon todavía rechaza la lista si una clave no está en su catálogo: hay que resolverlo antes de retirar una clave.

## Credenciales OBS

- `obsPublicId`: credencial recuperable del enlace. Es un secreto de acceso.
- `obsTokenHash`: hash de la versión anterior, solo para admitir enlaces antiguos. Al renovar, el enlace anterior queda invalidado.
- Las respuestas CRUD generales nunca incluyen estos valores (AUD-01).

## Flujo SSE

1. OBS abre `/events`. El servidor valida el acceso dos veces: antes y después de suscribirse, para reducir la ventana de una revocación concurrente.
2. El servidor envía `retry` (10 s) y el evento `connected`.
3. Eventos posibles:
   - `team-published`: el cliente vuelve a pedir los datos del overlay.
   - `badges-changed`: cambiaron las medallas del run o el juego que las define. El cliente vuelve a pedir los datos.
   - `access-revoked` y `run-deleted`: el cliente borra el contenido y cierra la conexión.
   - `server-shutdown`: el cliente cierra la conexión.
4. Un heartbeat cada 25 s mantiene viva la conexión.
5. Límites: 20 conexiones por partida y 500 en total. Por encima, `503` con `Retry-After`.
6. Si el búfer de escritura supera 64 KB, la conexión se cierra para no acumular datos.

7. El stream es dueño de todos sus recursos (suscripción, heartbeat y cupo) y los libera una sola vez, al cerrarse por cualquier motivo. Como `close` no se repite, al crearlo se mira también si el cliente ya se había ido durante la validación.

No hay polling mientras SSE está conectado.

## Recuperación en el cliente

- **Error de red o respuesta no válida tras una notificación:** se conserva el último equipo y se reintenta a los 5 s. El reintento se cancela al obtener datos válidos, al revocar o al desmontar la página.
- **401, 403, 404 o 410:** el overlay se vacía y no se reintenta.
- **Error del stream:** se revalida el enlace y se reconecta una vez a los 10 s.

## Cierre del servidor (AUD-04)

`SIGINT` y `SIGTERM` llaman a `app.close()`. El hook `preClose` envía `server-shutdown` a todos los streams activos y después se desconecta Prisma. Una conexión que todavía estaba validando su acceso recibe `503` y no abre el stream. Si el cierre supera 10 s, el proceso termina de forma forzada.

## Limitación conocida

Los eventos SSE se coordinan en memoria de una única instancia de API. Para escalar horizontalmente habría que usar un canal compartido, por ejemplo Redis Pub/Sub (AUD-08).
