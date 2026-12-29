# 0009. Candado por partida y tiempos de espera

- **Estado:** aceptada
- **Fecha:** 2026-12-27

## Contexto

Varias personas y pestañas escriben a la vez sobre la misma partida. Hasta ahora cada servicio comprobaba y después escribía, sin orden entre operaciones: las cuotas se podían superar, y un cambio del colaborador podía guardarse después de que lo quitaran. El historial, las reglas y el modo de solo lectura del MVP necesitan ese orden.

Con esperas también hay que decidir cuánto se espera. Con los valores por defecto de Prisma, agotar el pool terminaba en un `500`.

## Decisión

### Candado

- Toda escritura del dominio pasa por `writeToRun` ([run-write.ts](../../apps/api/src/modules/runs/run-write.ts)): abre una transacción `ReadCommitted`, bloquea la fila de la partida con `FOR NO KEY UPDATE`, comprueba el permiso y recién después ejecuta el cambio, con el mismo cliente.
- Aceptar una invitación y salir de la partida usan las piezas por separado (`runWriteTransaction` y `lockRun`), porque su permiso no es un rol sobre la partida. El orden es siempre partida y después invitación.
- La fila bloqueada incluye `finishedAt`. El modo de solo lectura, el historial y la pausa se agregan en ese único lugar.
- Quedan afuera eliminar la partida, revocar o renovar un enlace de OBS y publicar el equipo. Los motivos están en la [tabla de concurrencia](../architecture/pokemon-mvp.md#concurrencia). Crear una partida no tiene fila que bloquear: repetirla se resuelve con el `id` del cliente ([ADR 0012](0012-identidad-de-escrituras.md)).
- SSE y publicación van después de que la transacción se confirma.

### Tiempos

| Espera                  | Valor | Por qué                                                                                        |
| ----------------------- | ----- | ---------------------------------------------------------------------------------------------- |
| Candado                 | 2 s   | Alcanza para 10 escrituras de 300 ms sobre la misma partida                                    |
| Conexión libre del pool | 3 s   | Más que el candado: una partida trabada suelta sus conexiones antes de que las demás se rindan |
| Transacción completa    | 5 s   | Permite esperar todo el candado y trabajar después                                             |
| `Retry-After`           | 2 s   | Lo que tarda en vencer una espera del candado                                                  |

El pool sigue en cinco. Su propia espera de conexión sigue en 15 s, por el arranque de Neon, y rige las consultas sin transacción. La primera de cada solicitud es la sesión, así que ese arranque no consume los 3 s de la escritura.

La espera del candado se limita con `statement_timeout`, local a la transacción. Una vez tomado, ese límite se reemplaza por el tiempo que le queda a la transacción: el trabajo no hereda los 2 s y una consulta trabada tampoco espera sin límite. Si la base o el rol ya tenían un límite más estricto, se conserva. No se usan otros mecanismos porque:

- El tiempo de Prisma no interrumpe una consulta que está esperando.
- `lock_timeout` no alcanza. La cola de una fila tiene dos etapas y el reloj vuelve a empezar en la segunda: con 1 s se midieron 1,96 s de espera.

### Respuestas

| Situación                                                                      | Respuesta                                          |
| ------------------------------------------------------------------------------ | -------------------------------------------------- |
| Sin conexión, candado ocupado, transacción vencida o deshecha por un conflicto | `503 DATABASE_BUSY` con `Retry-After`              |
| Conexión perdida al confirmar: pudo guardarse o no                             | `500 WRITE_OUTCOME_UNKNOWN`, sin invitar a repetir |
| Error de negocio o de permisos                                                 | La de siempre                                      |
| Cualquier otro error de la base                                                | `500 INTERNAL_SERVER_ERROR`, como antes            |

Lo decide la etapa en la que falló: conexión, candado, trabajo o confirmación. Durante la confirmación, cualquier error es de resultado desconocido, salvo que Prisma informe que se negó a confirmar por tiempo vencido. Comprobado cortando la red en el `COMMIT` con un proxy local, antes y después de que PostgreSQL lo recibiera: en un caso no se guarda y en el otro sí, y la respuesta es la misma. La API no reintenta escrituras. Desde el [ADR 0012](0012-identidad-de-escrituras.md), un alta con `id` se puede repetir sin duplicarla; las demás siguen sin ser idempotentes.

## Mediciones

PostgreSQL 17 local, pool de cinco y 10 escrituras simultáneas. Se repiten con [measure-write-timeouts.ts](../../apps/api/scripts/measure-write-timeouts.ts).

| Caso (duración del trabajo)            | Prisma, antes       | Candado 1 s | **Elegidos** | Candado 5 s |
| -------------------------------------- | ------------------- | ----------- | ------------ | ----------- |
| Misma partida, 100 ms                  | 10 de 10            | 10 de 10    | 10 de 10     | 10 de 10    |
| Misma partida, 300 ms                  | 10 de 10            | 8 de 10     | 10 de 10     | 10 de 10    |
| Misma partida, 600 ms                  | 8 de 10             | 4 de 10     | 8 de 10      | 10 de 10    |
| Diez partidas, 600 ms                  | 10 de 10            | 10 de 10    | 10 de 10     | 10 de 10    |
| Otra partida mientras una está trabada | **Falla** a los 2 s | 1,0 s       | 2,0 s        | 5,0 s       |

Un registro real, con otros nueve a la vez sobre la misma partida, tardó 31 ms de mediana y 160 ms como máximo. La red hasta Neon suma a esos valores y no se midió.

## Alternativas descartadas

- **`Serializable` en todas las escrituras:** quien espera sigue viendo datos viejos, y obliga a reintentar.
- **Advisory locks de sesión:** no funcionan con el pooler en modo transacción.
- **Mutex en memoria:** deja de servir con más de una instancia o durante un despliegue.
- **Agrandar el pool:** oculta la espera y consume conexiones de Neon.
- **Esperar 5 s el candado:** aguanta más carga en una partida, a cambio de demorar 5 s a todas las demás.

## Consecuencias

- Las escrituras de una misma partida van de a una. Las de partidas distintas y las lecturas no esperan.
- Cinco escrituras trabadas en una partida ocupan todo el pool hasta 2 s.
- Los topes de Pokémon, overlays, colaboradores e invitaciones por partida pasan a ser exactos. El de partidas por persona, no.
- Un servicio nuevo que escriba en el dominio tiene que usar `writeToRun`.
- Falta comprobarlo a través de PgBouncer (B10).
