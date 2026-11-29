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

## Pruebas

- Unitarias: `run-access.test.ts`, `invitation-token.test.ts`, `run-collaborator.routes.test.ts` y las del frontend (`CollaboratorsPanel`, `AcceptInvitationPage`, `RunCard.role`, `DashboardPage.invitation`, `RunDetailsPage`).
- Integración con PostgreSQL: `apps/api/tests/run-collaborators-access.ts` y `apps/api/tests/run-invitations.ts`. Se ejecutan con `pnpm exec tsx tests/<archivo>` desde `apps/api`.

## Limitaciones conocidas

- No hay transferencia de la propiedad de una partida.
- Un colaborador no ve a los demás colaboradores.
- El rol `VIEWER` no se usa todavía.
- No hay límite de frecuencia para crear invitaciones.
- No se avisa al dueño cuando alguien acepta.
- No se probó de punta a punta con dos cuentas reales de Twitch.
