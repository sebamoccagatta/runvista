# 0010. Historial, solo lectura y protección frente al abuso

- **Estado:** aceptada
- **Fecha:** 2026-12-27

## Contexto

El [ADR 0009](0009-candado-por-partida.md) dejó un único punto de entrada para escribir en una partida. Sobre él faltaban tres cosas del MVP: guardar los hechos relevantes (D-02), respetar las partidas finalizadas (D-11) y evitar que el historial crezca por abuso sin bloquear acciones legítimas (T-1).

## Decisión

### Registrar y anular

- `writeToRun` entrega un [`RunHistory`](../../apps/api/src/modules/run-history/run-history.ts) ya atado a la transacción, la partida bloqueada y el actor autenticado. No hay otra forma prevista de escribir en `RunEvent`, ni un endpoint que acepte acontecimientos.
- Tiene cuatro operaciones: `record`, `findCurrent` (el último vigente), `void` (un hecho y sus excepciones) y `voidPokemon` (todo lo de un Pokémon, para D-10). No se puede editar ni borrar.
- Cada tipo tiene un esquema estricto. Un dato inválido es un error de programación: responde `500` y deshace el cambio.
- El texto se normaliza en la copia que va al historial, nunca en el dato original. JSONB rechaza solo dos cosas: el carácter nulo, que se quita, y medio emoji suelto (un sustituto UTF-16 sin su par), que se reemplaza por `U+FFFD`. Lo demás queda igual: emojis compuestos, acentos combinados, otros alfabetos y caracteres de control. Hace falta porque una columna de texto acepta un apodo con un emoji cortado: sin esto, registrar el hecho impediría la acción.
- [`toRunEventView`](../../apps/api/src/modules/run-history/run-event.view.ts) define la forma de lectura para B5b: `sequence` como texto, nombre visible actual, sin ids de cuentas, y `data` en `null` si no se reconoce.

### Qué se registra desde B1.3

| Operación actual                    | Hecho                                              | Cuándo se registra   |
| ----------------------------------- | -------------------------------------------------- | -------------------- |
| Marcar o desmarcar una medalla      | `BADGE_OBTAINED`; al desmarcar, se anula           | **B1.3**             |
| Registrar un Pokémon                | `POKEMON_REGISTERED`                               | B2, que lo reemplaza |
| Editar la especie                   | `CORRECTION`                                       | B2                   |
| Mover al cementerio o desde él      | `DIED`, `REVIVED`                                  | B2                   |
| Cambiar juego, desafío o aumento    | Ninguno: las reglas con acontecimiento nacen en B4 | —                    |
| Editar título, estado y otros datos | Ninguno: es una edición menor                      | —                    |
| Mover entre equipo y caja           | Ninguno                                            | —                    |

**`historyComplete` sigue en `false` para todas las partidas.** Hoy se puede mover un Pokémon al cementerio sin dejar un `DIED`: marcar el historial como completo sería falso.

**B2 es el candidato para activarlo**, al crear la partida, pero terminar B2 no alcanza. Condición: comprobar, operación por operación, que todo lo que en ese momento cambia un hecho relevante deja su acontecimiento, con una prueba que falle si alguna no lo hace. Las partidas anteriores nunca pasan a `true`, aunque registren hechos nuevos.

### Solo lectura

- `writeToRun` rechaza con `409 RUN_FINISHED` si la partida tiene `finishedAt`, después del candado y del permiso. A quien no tiene acceso le sigue respondiendo `404`.
- **Se rechaza por defecto.** Lo permitido lo pide con `allowFinished`: cancelar una invitación y quitar a un colaborador; en B5a, reabrir. No se deduce del permiso, porque invitar y quitar comparten `manageCollaborators`.
- Aceptar una invitación también se rechaza, sin gastar el enlace.
- Salir, los enlaces de OBS, eliminar la partida y publicar el equipo no pasan por esa comprobación.
- Solo cuenta `finishedAt`. "Completada" o "Abandonada" sin esa fecha se siguen editando (D-01).

### Protección frente al abuso (T-1)

| Mecanismo  | Valor                                                                  | Por qué                                                                                                                  |
| ---------- | ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| Frecuencia | 60 acciones por minuto, persona y partida, con `429` y `Retry-After`   | Supera todas las medallas, la Liga y los 30 objetivos marcados de corrido. Una prueba lo compara con el catálogo         |
| Tamaño     | Un tope por campo en cada tipo                                         | Nunca es menor que el del dato original. Un tope global de 2 KB habría rechazado un cambio de reglas válido              |
| Aviso      | Log desde 5.000 acontecimientos, como máximo una vez por día y partida | Solo informa. Se comprueba en una de cada 97 filas, después de confirmar y sin el candado: no hay recuento por escritura |

- **Acciones y acontecimientos son dos límites distintos.** El de frecuencia cuenta acciones: una con varios acontecimientos cuenta una vez. Por eso cada acción tiene un tope de **10 acontecimientos**: el hecho, una corrección y una excepción por cada una de las ocho reglas automáticas. Superarlo es un error de programación; B4 tiene que validar antes la lista de excepciones que recibe. Peor caso: 600 filas por minuto.
- Cuenta todo lo que inserta, también una `CORRECTION`. Lo que solo anula o no deja acontecimiento no cuenta y conserva el límite general por IP. Una prueba falla si otro archivo escribe en `RunEvent` o crea un `RunHistory`.
- Actúa al registrar, dentro de la transacción: se rechaza todo, nunca queda el cambio sin su acontecimiento.
- Se cuenta después del permiso. Quien no tiene acceso no ocupa memoria, y un colaborador que abusa no frena al propietario ni a otras partidas.
- Usa el mismo limitador que el de IP, con hasta 10.000 claves. Las vencidas se eliminan juntas al llegar a ese número, no antes: la memoria está acotada, pero no baja sola.
- **Si las 10.000 claves están vigentes, el límite cede: no se rechaza a nadie.** Se descarta la entrada más antigua, que no es necesariamente la más próxima a vencer, y su cuenta vuelve a cero. La memoria no crece. Para provocarlo hacen falta 10.000 pares de persona y partida registrando hechos en el mismo minuto, y el límite general de 120 escrituras por minuto e IP sigue activo. Rechazar a quien llega frenaría a personas ajenas al abuso, y contar en PostgreSQL agregaría una escritura a cada acción.
- El aviso corre después del `COMMIT` y la respuesta no lo espera. Si su consulta falla, solo queda una línea en el log. Usa las mismas 10.000 claves; en saturación, lo peor que puede pasar es repetir un aviso.
- **No hay tope de cantidad** y no se borra nada, tampoco los anulados.

## Mediciones

PostgreSQL 17 local. Se repiten con [measure-history-growth.ts](../../apps/api/scripts/measure-history-growth.ts).

| Acontecimientos previos | Registrar, buscar y anular | Buscar sin resultado | Comprobar el volumen |
| ----------------------- | -------------------------- | -------------------- | -------------------- |
| 0                       | 6,9 ms                     | 1,1 ms               | 1,1 ms               |
| 5.000                   | 7,0 ms                     | 1,7 ms               | 1,5 ms               |
| 20.000                  | 8,6 ms                     | 3,3 ms               | 1,5 ms               |
| 100.000                 | 17,8 ms                    | 12,0 ms              | 1,6 ms               |

- Una medalla ocupa unos 555 bytes, con índices. Alguien al tope todo el día sumaría unos 46 MB en una partida; el aviso llega a los 84 minutos.
- El mayor `RULES_CHANGED` posible ocupa 33 KB. Al tope todo el día serían unos 2,7 GB sin comprimir: lo tiene que acotar B4 (ver Consecuencias).
- 200.000 pares distintos de persona y partida dejaron unos 11 MB de memoria.

## Alternativas descartadas

- **Tope de acontecimientos por partida:** bloquearía capturas y muertes legítimas.
- **Contar todas las escrituras:** frenaría ediciones que no agregan historial.
- **Triggers en PostgreSQL:** no conocen al actor ni la intención, y una edición no se distingue de una evolución.
- **Contar los acontecimientos en cada escritura:** suma trabajo con el candado tomado, solo para avisar.
- **Decidir la solo lectura por permiso:** bloquearía quitar a un colaborador.

## Consecuencias

- B2, B4 y B5a registran con `history.record`. Un tipo nuevo se agrega en un solo archivo.
- El límite frena los ciclos, pero no elimina el crecimiento: una cuenta puede sostenerlo en varias partidas, hasta el límite por IP. El aviso existe para actuar a mano.
- Causa y detalles de una muerte (80 y 200 caracteres) y la situación de una excepción (300) no tienen todavía un máximo aprobado. B2 y B4 fijan el de entrada, y el esquema tiene que ser igual o mayor.
- B4 tiene que fijar una frecuencia menor para cambiar reglas y no registrar guardados sin cambios: a 60 por minuto, el mayor `RULES_CHANGED` crecería mucho más rápido que una medalla.
- La memoria es de una instancia: se reinicia con cada despliegue y no se comparte, igual que el límite por IP.
