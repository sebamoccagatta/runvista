# Colaboradores: arquitectura

Este documento describe cómo funciona el acceso compartido a una partida. La decisión y sus alternativas están en [0003](../decisions/0003-colaboradores-por-run.md).

## Componentes

| Pieza                         | Responsabilidad                                                                  |
| ----------------------------- | -------------------------------------------------------------------------------- |
| `RunParticipant` (Prisma)     | Un colaborador de una partida: `runId` + `userId` con rol `PLAYER`.              |
| `RunInvitation` (Prisma)      | Invitación de un solo uso. Guarda el hash del enlace, nunca el enlace.           |
| `run-access.ts`               | Define roles y acciones. `requireRunAction` decide si alguien puede actuar.      |
| `RunCollaboratorService`      | Crea, lista, cancela y acepta invitaciones. Quita colaboradores y permite salir. |
| `CollaboratorsPanel` (web)    | Panel del dueño: genera enlaces, ve pendientes y quita colaboradores.            |
| `AcceptInvitationPage` (web)  | Página `/invite/:token` donde se revisa y se acepta la invitación.               |
| `pending-invitation.ts` (web) | Recuerda el enlace en `sessionStorage` mientras la persona inicia sesión.        |

## Permisos

El rol sale de la partida: dueño si coincide con `Run.ownerId`, colaborador si hay una fila `PLAYER` en `RunParticipant`. El rol `VIEWER` existe pero no concede nada.

| Acción                | Dueño | Colaborador |
| --------------------- | ----- | ----------- |
| `view`                | Sí    | Sí          |
| `managePokemon`       | Sí    | Sí          |
| `manageBadges`        | Sí    | Sí          |
| `publishTeam`         | Sí    | Sí          |
| `manageConfiguration` | Sí    | No          |
| `manageOverlays`      | Sí    | No          |
| `editRun`             | Sí    | No          |
| `manageCollaborators` | Sí    | No          |

Los servicios de Pokémon, publicación y medallas llaman a `requireRunAction`. Si la partida no existe o la persona no tiene acceso, la respuesta es la misma (`404`), para no revelar qué partidas existen. Editar y borrar el run siguen siendo solo del dueño.

## Endpoints

| Método y ruta                                   | Quién                   |
| ----------------------------------------------- | ----------------------- |
| `POST /api/runs/:runId/invitations`             | Dueño                   |
| `GET /api/runs/:runId/collaborators`            | Dueño                   |
| `DELETE /api/runs/:runId/invitations/:id`       | Dueño                   |
| `DELETE /api/runs/:runId/collaborators/:userId` | Dueño                   |
| `POST /api/runs/:runId/leave`                   | Colaborador             |
| `GET /api/runs/:runId/events`                   | Dueño y colaboradores   |
| `GET /api/invitations/:token`                   | Cualquier sesión activa |
| `POST /api/invitations/:token/accept`           | Cualquier sesión activa |

Las respuestas de invitaciones llevan `Cache-Control: no-store`. Las escrituras bajo `/api/invitations/` pasan la verificación de origen, y el token se oculta en los registros del servidor.

## Invitaciones

- El token son 32 bytes aleatorios en hexadecimal (64 caracteres). Solo se guarda su hash SHA-256 (`tokenHash`, único). El enlace completo se muestra una única vez, al crearlo.
- Vence a los 7 días (`INVITATION_TTL_MS`), se puede cancelar y se consume al aceptarse.
- Topes por partida: 10 colaboradores (`MAX_COLLABORATORS`) y 10 invitaciones pendientes (`MAX_PENDING_INVITATIONS`).
- Aceptar consume la invitación con un `updateMany` condicional. Si dos personas la aceptan a la vez, gana una sola.
- Si quien acepta ya es dueño o colaborador, la invitación no se gasta y responde `409 ALREADY_MEMBER`. Si la partida está llena, `409 RUN_FULL`.
- Inválida, vencida, usada o cancelada responden igual: `404 INVITATION_INVALID`.

## Flujo de aceptación

1. La persona abre `/invite/:token`. Un token mal formado se descarta sin consultar a la API.
2. Si no tiene sesión, la página ofrece iniciar con Twitch y guarda el token en `sessionStorage` (`runvista.pendingInvitation`).
3. El login de Twitch siempre vuelve a `/app`. No hay parámetro de retorno, para evitar una redirección abierta.
4. `DashboardPage` detecta la invitación pendiente cuando la sesión está lista y vuelve a `/invite/:token`.
5. La persona ve quién la invita y a qué partida, y acepta. Después va a la página de la partida.

## Publicación y SSE

Los cambios de un colaborador disparan la misma publicación automática que los del dueño (ver [overlays](overlays.md)). Los cambios en medallas emiten `badges-changed`.

## Actualización en vivo entre miembros

Cuando alguien cambia algo, las demás personas que tienen la misma partida abierta lo ven sin recargar.

- **Canal:** `GET /api/runs/:runId/events` (SSE, con sesión). Lo puede abrir quien pueda ver la partida; un run ajeno o inexistente responde `404`. Se valida antes y después de suscribirse, igual que el canal de OBS.
- **Eventos:** `connected`, `pokemon-changed` (alta, edición o movimiento), `badges-changed` (medallas o juego), y `access-revoked` (le quitaron el acceso o se borró la partida). Los eventos no llevan datos: la página vuelve a pedir lo que necesita con su propia sesión.
- **Mismo bus que OBS, cupos aparte:** `OverlayEventBus` tiene un registro propio para miembros. Los límites son 30 conexiones por partida y 500 en total (`maxMemberConnectionsPerRun`, `maxMemberConnectionsTotal`), y no restan lugar a los overlays. OBS no recibe `pokemon-changed`: se entera por `team-published`.
- **Quitar a un colaborador** emite `member-removed`: se cierra solo la conexión de esa persona.
- **Salir de la partida** (`POST /leave`) emite el mismo `member-removed`, solo si la salida tuvo éxito: se cierran todas las conexiones en vivo que esa persona tenía en esa partida (todas sus pestañas) con `access-revoked`. Las demás personas siguen conectadas. Si la salida falla, no se cierra nada.
- **Cliente:** `useRunLiveUpdates` mantiene el canal abierto mientras la partida está cargada. Entrega contadores que los paneles usan como `refreshKey` para volver a pedir sus datos en silencio. Después de un corte, al recibir `connected` refresca Pokémon y medallas por si se perdió algún aviso.
- **Si falla un refresco de fondo**, el panel conserva lo que ya mostraba. No se avisa ni se reintenta hasta el siguiente evento o reconexión.

### Reconexión

Hay dos mecanismos distintos:

1. **Reconexión nativa de `EventSource`.** Ante un corte en el que el navegador no cierra el objeto (`readyState` queda en `CONNECTING`), reintenta solo. El servidor le sugiere esperar 10 s (`retry`), una vez que la conexión llegó a confirmarse. El hook solo muestra "Reconectando...": no los programa ni los cuenta, y no tienen límite propio.
2. **Reconexión controlada por el hook.** Si el navegador cierra el canal (`CLOSED`, por ejemplo ante una respuesta HTTP de error), el hook consulta `GET /api/runs/:runId` con la sesión antes de decidir:
   - `401`: la sesión venció. No reintenta.
   - `403` o `404`: se perdió el acceso o se borró la partida. No reintenta y la página vuelve a pedir la partida.
   - Cualquier otra respuesta, o un error de red: reintenta, hasta 8 veces (`MAX_RECONNECT_ATTEMPTS`).

Las esperas de los ocho intentos son 5, 10, 20, 40, 60, 60, 60 y 60 segundos, cada una con una variación aleatoria de ±20 %. El contador vuelve a cero al recibir `connected`. Si el octavo intento también falla y la consulta no indica `401`, `403` ni `404`, se detiene.

### Estados visibles

`RunLiveStatusNotice` muestra un aviso fijo al pie de la página de la partida:

| Estado         | Cuándo                                    | Qué se ve                                                          |
| -------------- | ----------------------------------------- | ------------------------------------------------------------------ |
| `idle`         | Primera conexión en curso, o no hay canal | Nada                                                               |
| `connected`    | El canal está confirmado                  | Nada visible; los lectores de pantalla reciben que está activa     |
| `reconnecting` | Hubo un error y se está reintentando      | "Reconectando..."                                                  |
| `offline`      | Se agotaron los ocho intentos             | "Sin sincronización", aviso de datos viejos y botón **Reintentar** |
| `signed-out`   | La consulta respondió `401`               | "Tu sesión venció" y enlace para iniciar con Twitch                |

**Reintentar** abre una conexión en el momento. Si falla, empieza otra ronda completa de ocho intentos.

Como el resto de los eventos, se coordina en memoria de una única instancia de API (ver la limitación de [overlays](overlays.md)).

## Pruebas

- Unitarias y con conexiones SSE reales: `run-access.test.ts`, `invitation-token.test.ts`, `run-collaborator.routes.test.ts`, `leave-live-channel.sse.test.ts`, `stream-lifecycle.sse.test.ts` y las del frontend (`use-run-live-updates`, `RunLiveStatusNotice`, `CollaboratorsPanel`, `AcceptInvitationPage`, `RunCard.role`, `DashboardPage.invitation`, `RunDetailsPage`).
- Integración con PostgreSQL: `apps/api/tests/run-collaborators-access.ts` y `apps/api/tests/run-invitations.ts`. Se ejecutan con `pnpm test:integration` (ver [validación](validation.md)).

## Limitaciones conocidas

- No hay transferencia de la propiedad de una partida.
- Un colaborador no ve a los demás colaboradores.
- El rol `VIEWER` no se usa todavía.
- No hay límite de frecuencia para crear invitaciones.
- No se avisa al dueño cuando alguien acepta.
- No se probó de punta a punta con dos cuentas reales de Twitch.
