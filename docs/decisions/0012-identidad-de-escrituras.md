# 0012. Identidad de las altas y guardas de las transiciones

- **Estado:** aceptada. La [parte 1](#parte-1-altas-implementado-en-b21) está implementada en B2.1, a la espera de su revisión e integración. La [parte 2](#parte-2-decisiones-para-los-bloques-siguientes) está decidida y **no implementada**.
- **Fecha:** 2026-12-28

## Contexto

Cuando se pierde la respuesta de una escritura, la web bloquea repetirla y vuelve a consultar. Esa consulta puede responder **antes** de que la escritura se confirme: muestra que no está, la persona la repite y se guardan las dos (P-3).

Reproducido con PostgreSQL real, con el `COMMIT` retenido en un proxy de red:

| Paso                                 | Partida                                 | Pokémon                                              |
| ------------------------------------ | --------------------------------------- | ---------------------------------------------------- |
| 1. La API termina y pide confirmar   | Transacción abierta                     | Transacción abierta, con el candado de la partida    |
| 2. Se consulta                       | No aparece                              | No aparece                                           |
| 3. Se repite la solicitud            | `201` de inmediato: no hay qué bloquear | Espera el candado                                    |
| 4. Se libera la primera confirmación | `201`                                   | `201`, y después `201` para la que esperaba          |
| 5. Resultado                         | **Dos partidas**                        | **Dos Pokémon**: el candado ordena, pero no reconoce |

## Parte 1. Altas (implementado en B2.1)

### Contrato

`POST /api/runs` y `POST /api/runs/:runId/pokemon` aceptan un `id` opcional, un UUID que elige el cliente. Es la clave primaria de la entidad: no hay tabla de claves, columnas, vencimientos ni migración.

| Respuesta         | Cuándo                                                                                                                                    |
| ----------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `201`             | Entidad nueva                                                                                                                             |
| `200`             | El id ya existe en el ámbito autorizado. Devuelve la entidad **como está ahora** y no la modifica, aunque la solicitud traiga otros datos |
| `409 ID_CONFLICT` | El id está ocupado en otro ámbito: partida de otra persona, o Pokémon de otra partida. Sin más datos                                      |

- **Un `200` confirma que existe, no que conserve los datos originales.** Pudo editarse, moverse o finalizarse desde entonces.
- **Permisos vigentes, siempre antes de responder.** Para una partida, el actor tiene que ser el dueño: ser colaborador no alcanza. Para un Pokémon se usa `writeToRun`, así que quien perdió el acceso recibe `404` aunque lo haya creado.
- **El id se busca antes de la cuota**: lo que ya existe no ocupa otro lugar. En las partidas, que no tienen candado, se vuelve a buscar antes de rechazar por cuota: el último lugar pudo ocuparlo ese mismo id.
- **Se distingue el id ocupado de la posición ocupada** por el índice que informa PostgreSQL, no por el estado pedido.
- **Sin `id`, todo sigue como antes**, y P-3 también.
- La pausa y la partida finalizada rechazan el reintento de un Pokémon como cualquier escritura. La consulta sigue disponible.
- Un `200` no registra acontecimientos ni repite el cambio. Sí vuelve a avisar y a reconciliar la publicación, porque la primera respuesta pudo perderse antes de hacerlo.

### Concurrencia

- **Pokémon:** el candado de la partida ya ordena las repeticiones ([ADR 0009](0009-candado-por-partida.md)). La segunda ve lo que guardó la primera.
- **Partida:** no hay fila que bloquear. `INSERT … ON CONFLICT DO NOTHING` espera a la transacción que está creando ese id: si se confirma, no inserta y se relee; si se deshace, inserta. Esa espera se limita a 2 s, como la del candado, y al agotarse responde `503 DATABASE_BUSY`.

### Invitaciones

Aceptar otra vez una invitación responde `200` con la partida si la usó **la misma persona** y **conserva el acceso**. No escribe nada. Si perdió el acceso o la usó otra persona, sigue siendo `404 INVITATION_INVALID`: repetir nunca devuelve un permiso revocado.

### Recuperación en la web

- **Un UUID por intención de alta.** Se conserva en los reintentos, aunque se cambie lo escrito; una intención nueva usa otro. Hay una intención pendiente a la vez: una partida, y un Pokémon por partida.
- **Se anota en `sessionStorage` antes de enviar**, y solo tipo, id, id de la partida e id del usuario. Nunca lo escrito, credenciales, invitaciones ni enlaces.
- **Hasta confirmar la sesión no se ofrece nada ni se empieza un alta.** Podría haber una anterior sin reconocer, y no se sabría a quién atribuir la nueva. La navegación y las lecturas siguen disponibles. Lo de otra persona se borra sin mostrarlo. Una sesión vencida lo conserva; cerrar sesión lo borra. Un registro inválido se descarta.
- **Sin almacenamiento, vive en memoria**, también a nombre de quien la envió. En ese caso una recarga lo pierde.
- **Un formulario nuevo no toma el id de otra alta.** Solo se repite el de la que se estaba retomando al abrirlo o el que ese formulario ya envió.
- **Nunca se reenvía solo.** Al recargar únicamente se consulta: la partida por `GET /api/runs/:id`, porque la lista tiene un tope de 50, y el Pokémon en la lista completa.
- **El registro se borra** con `201`, `200` o `ID_CONFLICT`, al encontrar el id, al descartarlo o si se rechaza el **primer** intento. Si se confirma cuando la persona ya salió de esa pantalla, queda para que la próxima consulta lo muestre. El rechazo de un **reintento** no lo borra: no dice nada del envío anterior.
- **Una respuesta tardía solo afecta a su propio id.** No borra ni confirma otra intención, y tampoco lleva a la partida creada a quien ya salió de la biblioteca. Una consulta reemplazada, descartada o de otra sesión se ignora.
- **Si no aparece** se puede reconsultar, volver a cargarla con el mismo id o descartarla, con el aviso de que todavía podría aparecer. Una consulta fallida no desbloquea.
- **Si ya existía y no coincide con lo escrito**, el formulario se conserva y la persona elige entre editar la existente o registrar otra.

### Despliegue

La API nueva tiene que estar **en servicio y verificada antes de publicar la web** que envía `id`: la anterior rechaza ese campo con `400`, sin guardar nada. Los despliegues automáticos de Netlify y Northflank no garantizan ese orden, así que no alcanza con integrar en `main`. Una vuelta atrás de la API exige volver también la web, o las altas fallan. La operación se define en B10 ([lanzamiento](../product/mvp-release-plan.md#lanzamiento)).

### Riesgos aceptados

- Otra pestaña o dispositivo no conoce el alta pendiente.
- Si se cambia de cuenta desde otra pestaña, esta no se entera hasta volver a consultar la sesión. Un alta enviada en ese intervalo la guarda la cuenta nueva, pero se anota a nombre de la anterior: el registro se borra al detectar el cambio y nadie lo hereda, así que esa alta deja de reconocerse.
- Si otra partida ocupa el último lugar mientras la primera solicitud todavía no se confirmó, su repetición puede responder `QUOTA_EXCEEDED`. No guarda nada, y la web conserva la duda hasta reconsultar. El tope de partidas sigue sin ser exacto (H-08).
- Descartar un alta que todavía está en curso y cargarla de nuevo puede duplicarla.
- Repetir el alta de algo que se eliminó lo vuelve a crear: no quedan registros de ids eliminados.
- Crear una invitación, renovar un enlace de OBS o publicar a mano no llevan identidad: repetirlos genera otra invitación, otro enlace u otra versión.
- Una edición simple o una medalla demorada puede pisar un cambio intermedio.

### Alternativas descartadas

- **Tabla de claves de idempotencia:** suma una migración, vencimientos y limpieza, para lo mismo que ya da la clave primaria.
- **Comparar por contenido:** no distingue dos altas iguales a propósito.
- **Guardar el formulario en `sessionStorage`:** deja datos de la persona en el navegador para un caso raro.
- **`409` cuando los datos difieren:** obligaría a guardar los originales. Los actuales pudieron cambiar por una edición legítima.

## Parte 2. Decisiones para los bloques siguientes

**Nada de esto existe todavía.** Hoy `/move` y las respuestas de Pokémon funcionan igual que antes de este documento.

### Revisión de transiciones (B2)

- `transitionRevision` es un número **calculado**, sin columna: los `DIED`, `REVIVED`, `EVOLVED` y `CORRECTION` del Pokémon, más cuántos de ellos están anulados. Solo crece.
- No sirve el id del último hecho vigente, porque al anular vuelve al valor anterior. Tampoco `updatedAt`, que cambia con cualquier edición.
- El estado del Pokémon y su revisión se tienen que leer de forma **coherente**: dos consultas sueltas podrían mezclar un estado viejo con una revisión nueva.
- Toda `CORRECTION` lleva `pokemonId` cuando se refiere a un Pokémon. Sin él no entra en la cuenta.

### Evolucionar, morir y revivir (B2)

- Tienen endpoints propios y exigen `expectedRevision`. Si no coincide, `409 POKEMON_CHANGED`: repetir una transición ya guardada no la aplica dos veces.
- Anular conserva `expectedEventId`.

### `/move` (B2)

- Rechaza todo cruce con el cementerio, en los dos sentidos, con `422 TRANSITION_REQUIRED`. Es `422` porque la web anterior muestra cualquier `409` como «Esa posición del equipo ya está ocupada».
- Reemplaza la idea de que `/move` registre la muerte o reviva. La web actual mueve al cementerio con `/move`, así que se adapta en el mismo PR.
- Registrar un Pokémon directamente en el cementerio no deja un `DIED`. Hay que resolverlo antes de activar `historyComplete`.

### Otras altas

- Los encuentros fallidos (B2) y los objetivos (B5a) usan ids del cliente, con el contrato de la parte 1.
- Finalizar y reabrir (B5a) siguen el mismo principio que las transiciones: declarar el estado del que se parte.

## Comprobado

- **PostgreSQL real:** [run-write-identity.ts](../../apps/api/tests/run-write-identity.ts) y [run-invitations.ts](../../apps/api/tests/run-invitations.ts). Los `COMMIT` se demoran o se cortan en la red; el reinicio y la pausa usan la API como proceso.
- **Simulado:** la recuperación en la web corre en jsdom contra una API falsa con estado, incluidas las respuestas fuera de orden.
- **Chrome real, API y PostgreSQL descartables:** recarga, consulta fallida, reintento con el mismo id, `200` con otros datos, descarte, Pokémon en móvil e invitación. Las respuestas se cortan en el navegador.
- **Pendiente:** a través de PgBouncer y Neon (B10).
