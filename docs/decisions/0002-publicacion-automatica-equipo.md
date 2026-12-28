# 0002. Publicación automática del equipo en OBS

- **Estado:** aceptada
- **Fecha:** 2026-11-28
- **Reemplaza a:** [0001](0001-publicacion-manual-equipo.md)

## Contexto

La decisión 0001 exigía pulsar **Actualizar OBS** después de cada cambio del equipo, para que el público no viera estados intermedios. En la práctica fue incómodo: había que acordarse de publicar, y el equipo en pantalla quedaba desactualizado si el streamer se olvidaba.

## Decisión

El equipo se publica solo, al instante, cada vez que cambia lo que se ve en el overlay.

- Después de agregar, editar o mover un Pokémon, la API compara el equipo actual con el último snapshot publicado. Si coinciden (mismos Pokémon en los mismos espacios, con el mismo apodo, nivel, forma, brillo y ball), no publica nada y no sube la versión.
- Los cambios en Pokémon de la caja no publican, porque no alteran el equipo.
- Si hay diferencia, guarda un snapshot nuevo, incrementa `version` y avisa por SSE (`team-published`).
- Un fallo al publicar no afecta a la acción del usuario: el cambio ya se guardó y el error se registra.
- Si dos cambios llegan a la vez y chocan en la transacción serializable, se reintenta hasta tres veces. Desde el 2026-12-26, un fallo que persiste o que no es un choque se sigue reintentando en segundo plano por unos dos minutos (ver [overlays](../architecture/overlays.md)).
- El permiso se exige al guardar el cambio, no al publicarlo. La publicación automática es una sincronización interna por partida: no guarda quién hizo el cambio ni depende de que conserve el acceso. No actúa en nombre del dueño ni de un usuario especial.
- El botón **Actualizar OBS** se quitó. `POST /api/runs/:runId/pokemon/publish` sigue disponible, fuerza una publicación y comprueba el permiso de quien la pide.

## Alternativas descartadas

- **Esperar unos segundos desde el último cambio (debounce):** evitaría mostrar estados intermedios, pero OBS reaccionaría con demora y habría que mantener un temporizador por partida en el servidor.
- **Publicar en cada cambio sin comparar:** generaría versiones y tráfico SSE sin ningún cambio visible.
- **Mantener un botón de respaldo:** más opciones en pantalla para un caso que no se da: la publicación ya es automática.

## Consecuencias

- Un cambio en dos pasos (por ejemplo, sacar un Pokémon del equipo y poner otro) publica dos veces. Con las animaciones del overlay se ve como una salida y una entrada.
- El público ve los cambios en el momento, incluidos los de nivel. Si el streamer quiere preparar un equipo sin mostrarlo, debe hacerlo en la caja.
- La versión solo sube cuando cambia lo visible.
- Las medallas siguen un modelo distinto y complementario: se leen en vivo, sin snapshot (ver [overlays](../architecture/overlays.md)).

Detalles de la implementación en [overlays](../architecture/overlays.md).

## Actualización: B7.1

El estudio vuelve a ofrecer una acción manual, **Publicar ahora**, junto a la fecha de la última publicación. Reemplaza el descarte de «Mantener un botón de respaldo»: si una publicación automática se abandona, el error solo queda en el registro del servidor y la persona no tenía cómo recuperarse sin volver a editar el equipo.

- La publicación automática sigue siendo el comportamiento principal y no cambia. **No hace falta pulsar el botón después de modificar el equipo.**
- La acción manual es de recuperación. Usa el mismo `POST /api/runs/:runId/pokemon/publish`, disponible para el dueño y los colaboradores.
- Publicar guarda un snapshot nuevo y avisa a los overlays conectados. **No confirma que OBS lo haya recibido ni que lo esté mostrando**, y la pantalla lo dice.
- La API informa solo la versión y la fecha de la última publicación. Con eso, la pantalla distingue tres estados: publicado en tal fecha, nunca publicado y consulta no disponible. No muestra «actualizado» ni «pendiente»: haría falta comparar el equipo con el snapshot, y ese dato no se expone.
- Mientras hay una publicación en curso no se puede pedir otra. Con `WRITE_OUTCOME_UNKNOWN`, o si la respuesta se pierde o no se entiende, se vuelve a consultar la fecha antes de permitir repetirla, aunque se haya cambiado de sección.
