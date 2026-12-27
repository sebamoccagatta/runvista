# 0003. Colaboradores por run

- **Estado:** aceptada
- **Fecha:** 2026-11-29

## Contexto

Hasta ahora solo el dueño de una partida podía actuar sobre ella. Un streamer que juega y transmite necesita que alguien de confianza, por ejemplo un moderador, lo ayude a registrar Pokémon y a marcar medallas sin darle control total de la partida ni de sus overlays.

## Decisión

El acceso se concede **por run**, no por persona ni por cuenta.

- Ser colaborador es una fila de `RunParticipant` (`runId` + `userId`) con rol `PLAYER`. Colaborar en un run no da ningún acceso a los demás runs del mismo dueño. No existe un grupo de colaboradores de la cuenta.
- Qué puede hacer cada rol, dentro de ese run:

  | Acción                                             | Dueño | Colaborador |
  | -------------------------------------------------- | ----- | ----------- |
  | Ver el run y su equipo                             | Sí    | Sí          |
  | Registrar, editar y mover Pokémon (con cementerio) | Sí    | Sí          |
  | Marcar o desmarcar medallas                        | Sí    | Sí          |
  | Que el overlay se actualice por sus cambios        | Sí    | Sí          |
  | Configuración, overlays y enlaces de OBS           | Sí    | No          |
  | Editar o borrar el run                             | Sí    | No          |
  | Invitar, ver y quitar colaboradores                | Sí    | No          |
  | Salir del run                                      | No    | Sí          |

- Una única función de acceso (`requireRunAction`) decide qué rol tiene cada persona y si puede realizar la acción. Los servicios le preguntan a ella en lugar de comparar `ownerId` por su cuenta. Un run ajeno y uno inexistente responden igual, para no revelar qué partidas existen.
- Se invita con un **enlace de un solo uso**:
  - Solo se guarda el hash del enlace, nunca el valor que se comparte.
  - Vence a los 7 días, se puede cancelar, y sirve para una sola persona.
  - Hay un tope de 10 colaboradores y 10 invitaciones pendientes por run.
  - Aceptar no gasta el enlace de quien ya es dueño o colaborador. Si dos personas lo abren a la vez, entra solo una.
  - Un enlace inválido, vencido, usado o cancelado responde siempre lo mismo.
- La publicación automática del equipo (decisión [0002](0002-publicacion-automatica-equipo.md)) también se dispara con los cambios de un colaborador.
- El rol `VIEWER` existe en el modelo pero no se concede: ninguna invitación lo crea.

## Alternativas descartadas

- **Colaboradores por cuenta:** un colaborador vería todos los runs del dueño, incluidos los que no quiere compartir. Es lo opuesto a lo pedido.
- **Invitar por nombre de Twitch:** exige que la otra persona ya haya iniciado sesión en Runvista, y agregar a alguien por un nombre mal escrito es más fácil de equivocar que compartir un enlace.
- **Enlace reutilizable:** cualquiera que lo reenviara sumaría gente sin que el dueño lo sepa.
- **Volver a la invitación con un parámetro de retorno en el login:** el login con Twitch solo vuelve a `/app`. Aceptar una dirección de retorno abriría una redirección abierta. En su lugar, el enlace se recuerda solo en la pestaña (`sessionStorage`) antes de ir al login y se retoma al volver.
- **Dar al colaborador acceso a la configuración o a los overlays:** cambiaría lo que ve el público y los enlaces de OBS, que son un secreto de acceso.

## Consecuencias

- Un colaborador puede cambiar niveles, apodos y balls. Lo que cambia en el equipo se publica en OBS en el momento, igual que si lo hiciera el dueño.
- El dueño puede quitar a un colaborador en cualquier momento y el acceso se pierde de inmediato. Un colaborador puede salir por su cuenta. El dueño no puede salir ni quitarse a sí mismo.
- Aceptar una invitación es una escritura fuera de `/api/runs`, así que la verificación de origen se amplió a `/api/invitations/`. El enlace se oculta en los registros del servidor.
- No hay avisos cuando alguien acepta una invitación: el dueño lo ve al abrir la lista de colaboradores.
- La migración `add_run_invitations` agrega la tabla `RunInvitation`.

Detalles de la implementación en [colaboración](../architecture/collaboration.md).

## Aclaración posterior (2026-12-27)

La decisión original se mantiene: un colaborador no accede a la configuración ni a los overlays, y no puede modificarlos.

El MVP Pokémon amplía solo la **lectura**. El colaborador podrá consultar las reglas del desafío, porque necesita entender las advertencias que va a confirmar ([D-09](../product/pokemon-mvp.md#decisiones-aprobadas)). Las verá por un endpoint propio, que no expone el resto de la configuración, los overlays ni los enlaces de OBS. Modificarlas sigue siendo exclusivo del dueño. Todavía no está implementado.
