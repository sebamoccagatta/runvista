# MVP Pokémon: análisis y diseño técnico

Fecha: 2026-12-27. Base analizada: `main` en `277d0b2`. Implementado hasta ahora: B0 y B1, con el [modelo de datos](#modelo-de-datos) (B1.1), el [candado por partida](#concurrencia) (B1.2), el [registro del historial](#historial) con la solo lectura (B1.3) y la [pausa de escrituras](#vuelta-atrás-de-la-api) (B1.4).

El comportamiento esperado está en la [especificación funcional](../product/pokemon-mvp.md) y el orden de trabajo en el [plan de lanzamiento](../product/mvp-release-plan.md).

**Estado:** las [17 decisiones](../product/pokemon-mvp.md#decisiones-aprobadas) de producto están aprobadas. Una revisión independiente aprobó el diseño para B0 y sus [15 hallazgos](#trazabilidad-de-la-revisión) están incorporados.

Este documento separa las [decisiones técnicas aprobadas](#decisiones-técnicas-aprobadas), los [detalles por resolver](#detalles-por-resolver) y las [hipótesis por comprobar](#hipótesis-por-comprobar). El resto del modelo, los endpoints y los formatos son la forma propuesta de cumplirlas: se confirman en la revisión de cada bloque.

| Marca    | Significado                                                         |
| -------- | ------------------------------------------------------------------- |
| **[C]**  | Confirmado en el código o con una prueba                            |
| **[P]**  | Propuesta técnica: detalle de implementación, no requisito          |
| **[H]**  | Hipótesis por comprobar                                             |
| **[A]**  | Aprobado                                                            |
| **D-n**  | [Decisión aprobada](../product/pokemon-mvp.md#decisiones-aprobadas) |
| **DT-n** | [Decisión técnica aprobada](#decisiones-técnicas-aprobadas)         |
| **T-n**  | [Detalle por resolver](#detalles-por-resolver) dentro de un bloque  |

## Ideas centrales

1. **Agregar sin tocar lo que leen los clientes viejos.** Todo dato nuevo va en columnas, tablas o campos nuevos. No se amplía ningún enum ni se cambia el formato del layout. Eso permite que la API anterior **lea** los datos nuevos sin fallar, pero no alcanza para que **escriba** sin riesgo: ver [vuelta atrás](#vuelta-atrás-de-la-api).
2. **Un candado por partida.** Cada escritura del dominio bloquea la fila de su partida; publicar el equipo no lo usa. Resuelve con un solo mecanismo las posiciones, los JSONB, las reglas y el modo de solo lectura.
3. **El historial no reemplaza al estado.** La situación actual se lee de las tablas actuales. Los acontecimientos solo cuentan lo que esas tablas no pueden contar.

## Estado actual reutilizable

| Pieza                                                                   | Uso en el MVP                                                                     |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `run-access.ts`                                                         | Se amplía con acciones nuevas. Ya se consulta dentro de las transacciones **[C]** |
| `RunPokemonService`                                                     | Base del registro, la edición y los movimientos **[C]**                           |
| Restricciones de `RunPokemon` (posición única, posición solo en equipo) | Red de seguridad de la base; no cambian **[C]**                                   |
| `TeamSynchronizer` y `createTeamAutoPublisher`                          | Sin cambios de fondo: siguen publicando solo el equipo **[C]**                    |
| `OverlayEventBus` y los dos canales SSE                                 | Se suman eventos sin datos, con los mismos cupos **[C]**                          |
| `packages/overlay-engine`                                               | Conserva el layout v2; se agrega un módulo para los elementos nuevos **[P]**      |
| `badges.ts`                                                             | Medallas, topes y Liga. Falta un identificador estable por rival **[C]**          |
| Selectores de especie, forma, objeto y Poké Ball                        | Pasan al modal de registro y edición **[C]**                                      |
| `EditPokemonDialog`                                                     | Patrón de `<dialog>` para los modales nuevos **[C]**                              |
| `useRunLiveUpdates`                                                     | Se mueve al contenedor de la partida: una sola conexión por pestaña **[P]**       |

## Diferencias entre hoy y el MVP

| Tema           | Hoy **[C]**                                                                   | MVP                                                 |
| -------------- | ----------------------------------------------------------------------------- | --------------------------------------------------- |
| Registro       | El cliente elige destino y posición; por defecto, caja                        | La API asigna el lugar                              |
| Evolución      | Es un cambio de `speciesId` en la edición, sin distinguirlo de una corrección | Acción propia con acontecimiento                    |
| Muerte         | Es mover a `FAINTED`; se puede volver directo al equipo                       | Acción propia; revivir va siempre a la caja         |
| Reordenar      | Una posición ocupada responde `409`; no se puede intercambiar                 | Reordenar e intercambiar                            |
| Eliminar       | No existe                                                                     | Solo el propietario                                 |
| Reglas         | `challengeType` es una etiqueta                                               | Configuración por partida con advertencias          |
| Liga           | Informativa; no se guarda ninguna victoria                                    | Se marca cada combate                               |
| Ciclo de vida  | Cinco estados, cualquier transición, sin efecto                               | Finalizar y reabrir, con solo lectura               |
| Historial      | No existe                                                                     | Tabla consultable                                   |
| Overlay        | Exactamente seis espacios y una fila de medallas                              | Diez elementos más                                  |
| Guardar diseño | No avisa a OBS                                                                | Lo avisa automáticamente (D-13)                     |
| Configuración  | `GET` solo para el propietario                                                | El colaborador puede leer las reglas (D-09)         |
| Listado        | Hasta 50 partidas, sin resumen; devuelve la fila completa de `Run`            | Resumen por partida; sin columnas JSONB en la lista |

Habilidades y movimientos no existen en el modelo ni en los catálogos **[C]**. Quedan fuera del MVP **[A]**.

## Modelo de datos

Implementado en B1.1 **[C]**, en las migraciones `20261227200000_add_mvp_foundation` y `20261227200100_mvp_foundation_constraints`. Son cambios aditivos: columnas opcionales o con valor por defecto y dos tablas nuevas. Todavía no las usa ninguna función.

```prisma
model Run {
  // ...campos actuales, sin cambios
  outcome          String?   @db.VarChar(20)  // completed | lost | abandoned
  finishedAt       DateTime?
  historyComplete  Boolean   @default(false)  // true al crear, cuando se active
  failedEncounters Json      @default("[]")   // [A]
  objectives       Json      @default("[]")   // [A]
}

model RunConfiguration {
  // ...campos actuales, sin cambios
  rules Json?                                 // [A] null = sin reglas activas
}

model RunPokemon {
  // ...campos actuales, sin cambios
  locationKey  String? @db.VarChar(80)        // clave del catálogo
  locationName String? @db.VarChar(80)        // texto libre; excluye a locationKey
  obtainMethod String? @db.VarChar(20)        // null = sin especificar
  originSpeciesId Int?                        // primera especie conocida (D-15)
}

model RunLeagueVictory {                      // igual que RunBadge
  id         String   @id @default(uuid()) @db.Uuid
  runId      String   @db.Uuid                // FK, onDelete: Cascade
  memberKey  String   @db.VarChar(60)
  defeatedAt DateTime @default(now())
  @@unique([runId, memberKey])
}

model RunEvent {
  id         String    @id @default(uuid()) @db.Uuid
  sequence   BigInt    @unique @default(autoincrement()) // orden real (DT-2)
  runId      String    @db.Uuid               // FK, onDelete: Cascade
  type       String    @db.VarChar(40)
  occurredAt DateTime  @default(now())        // solo para mostrar
  actorId    String?   @db.Uuid               // FK, onDelete: SetNull
  pokemonId  String?   @db.Uuid               // FK [runId, pokemonId], onDelete: SetNull
  parentId   String?   @db.Uuid               // FK [runId, parentId], NoAction: excepción -> hecho que la causó
  data       Json      @default("{}")
  voidedAt   DateTime?
  voidedById String?   @db.Uuid               // FK, onDelete: SetNull
  @@unique([runId, id])                       // destino de la clave de parentId; igual en RunPokemon
  @@index([runId, sequence(sort: Desc)])
  @@index([runId, type, sequence(sort: Desc)])
  @@index([pokemonId, sequence(sort: Desc)])
  @@index([parentId])
}

model RunOverlay {
  // ...campos actuales, sin cambios; `layout` sigue siendo v2
  widgets       Json?                         // elementos nuevos (D-04)
  designVersion Int @default(0)               // sube solo al guardar el diseño (DT-9)
}
```

Restricciones `CHECK`:

- `outcome` y `finishedAt`, presentes o ausentes a la vez; `outcome`, solo uno de sus tres valores.
- `locationKey` y `locationName`, nunca juntas; `originSpeciesId`, en el mismo rango que `speciesId`.
- `failedEncounters` y `objectives` son arrays, y `objectives` tiene 30 elementos como máximo. La cantidad de encuentros fallidos se agrega en B2 (T-3).
- `rules`, `widgets` y `data` son objetos. "Sin reglas" y "sin elementos" son `NULL`, nunca un `null` de JSON.
- `voidedById` exige `voidedAt`; `designVersion` no es negativa.

Al eliminar un Pokémon, `ON DELETE SET NULL ("pokemonId")` vacía solo esa columna y el acontecimiento sigue en su partida. Prisma no puede expresar esa lista: muestra una advertencia al validar y no la detecta como diferencia. Si una migración futura recrea esa clave, hay que conservarla; una integración lo comprueba.

`type` y `obtainMethod` no tienen una lista cerrada en la base: crecen con los bloques y los valida la API.

Ajustes respecto de la propuesta:

| Ajuste                                                      | Motivo                                                                                                                                                                                                                                        |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Los índices por tipo y por Pokémon incluyen `sequence`      | Sin ella, filtrar obliga a ordenar en cada página. Con 20.000 acontecimientos, cada índice alcanza para filtrar y entregar las filas en orden. Para conjuntos chicos, PostgreSQL a veces prefiere filtrar con él y ordenar en memoria **[C]** |
| `parentId` es una clave foránea, con índice                 | Anular un hecho busca sus excepciones. La clave impide que apunte a algo inexistente                                                                                                                                                          |
| `parentId` y `pokemonId` usan claves compuestas con `runId` | Con claves simples, un hecho podía apuntar a otra partida, y por `parentId` eso impedía eliminarla **[C]**. Requieren un índice único `(runId, id)` en `RunEvent` y en `RunPokemon`                                                           |
| `data` no tiene tope de tamaño en la base                   | Un `RULES_CHANGED` con 20 reglas propias de 200 caracteres supera los 2 KB propuestos: el tope bloquearía un cambio legítimo. Se resolvió con T-1                                                                                             |

### Por qué no se amplían los enums

- **Estado "Perdida".** La web actual valida cada partida contra una lista cerrada de estados y, si una falla, rechaza **toda** la lista (`runs.api.ts`, `isRun`) **[C]**. Un valor `LOST` dejaría sin biblioteca a las pestañas viejas. Además, el cliente Prisma anterior podría fallar al leer un valor de enum que no conoce **[H]**, lo que complicaría volver atrás.
  Con `outcome` aparte, `status` guarda el equivalente que ya se entiende: `COMPLETED` o `ABANDONED` (también para "Perdida").
- **Modalidades.** `configuration.api.ts` hace lo mismo con `challengeType` **[C]**. La modalidad nueva se guarda en `rules.preset` y `challengeType` recibe el equivalente: Normal → `NORMAL`; las dos Nuzlocke → `NUZLOCKE`; las dos Randomlocke → `RANDOMLOCKE`; Personalizado → `CUSTOM`.

El costo es un dato derivado repetido. Se elimina en una migración posterior, cuando no queden clientes viejos.

### Campos JSONB

| Campo              | Forma                                                                                       | Límites propuestos                                    |
| ------------------ | ------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| `failedEncounters` | `{ id, locationKey?, locationName?, speciesId?, reason?, occurredAt, actorId }[]`           | Motivo de 200 caracteres; cantidad por resolver (T-3) |
| `objectives`       | `{ id, text, completedAt? }[]`, en orden                                                    | 30 elementos; texto de 120 caracteres                 |
| `rules`            | `{ version: 1, preset, rules: [{ key, mode, params? }], custom: [{ id, text }], levelCap }` | 20 reglas propias de 200 caracteres; 100 especies     |
| `widgets`          | `{ version: 1, order, locked, items }`                                                      | 20 elementos; textos de 200 caracteres                |
| `RunEvent.data`    | Mínimo por tipo                                                                             | Un tope por campo en cada tipo (T-1)                  |

- Se validan con Zod al escribir **y** al leer. Un valor ilegible se degrada a "sin datos" con un registro en el log; nunca impide abrir la partida ni responde 404 en OBS.
- Viven en `Run` y no en `RunConfiguration` porque esa fila no existe hasta elegir el juego **[C]**.
- Las respuestas de partidas, Pokémon y configuración usan un `select` cerrado desde B1.1 **[C]**. Devolvían la fila entera: la lista habría enviado hasta 50 veces esos JSONB. Cada bloque suma los campos que expone.

## Historial

**[A], D-02.** Una tabla independiente, porque necesita orden, filtros y paginación.

Implementado en B1.3 **[C]**: registrar y anular, dentro de `writeToRun`. Hoy lo usa solo la marca de medallas; B2, B4 y B5a suman los demás hechos. Decisión en el [ADR 0010](../decisions/0010-historial-y-solo-lectura.md).

**Orden [A], DT-2.** `sequence` es una secuencia creciente de PostgreSQL. Define cuál es el último hecho, qué se puede anular y el cursor del historial. `occurredAt` solo se muestra: sale del reloj de la API, tiene precisión de milisegundos y puede empatar.

- El valor se asigna al insertar, siempre **con el candado de la partida ya tomado**. Así, dentro de una partida, el orden de la secuencia es el orden real.
- Es global y puede tener saltos, por otras partidas o por una transacción deshecha. No es un contador, no se muestra como tal y nada debe suponer valores consecutivos.
- La base genera valores únicos y crecientes, pero no garantiza por sí sola el orden entre escrituras simultáneas: lo da el [candado](#concurrencia).
- La API la envía y la recibe como texto: es un entero de 64 bits, y un `number` de JavaScript pierde precisión desde 2^53 + 1 **[C]**.
- La columna es `GENERATED ALWAYS AS IDENTITY`. Con `BIGSERIAL`, el rol de la API necesitaría `USAGE` sobre la secuencia y, si faltara en producción, fallaría toda escritura que registre un hecho. Con `IDENTITY` alcanza el `INSERT` sobre la tabla **[C]**.
- `IDENTITY` **no** alcanza para proteger el orden: admite `INSERT ... OVERRIDING SYSTEM VALUE` y `UPDATE ... SET sequence = DEFAULT`. Lo impiden los permisos del rol de la API, que solo puede agregar hechos y anularlos **[C]**. Ver el [ADR 0011](../decisions/0011-pausa-y-recuperacion.md).
- La secuencia usa `CACHE 1`. Con más, cada conexión reservaría un tramo y el orden dejaría de ser el real. Una integración lo controla.

| Tipo                           | `data`                                           | Al anularlo                                                                           |
| ------------------------------ | ------------------------------------------------ | ------------------------------------------------------------------------------------- |
| `POKEMON_REGISTERED`           | especie, apodo                                   | Solo al eliminar el Pokémon                                                           |
| `ENCOUNTER_FAILED`             | id del encuentro, etiqueta de ubicación, especie | Al eliminar el encuentro                                                              |
| `EVOLVED`                      | especie, forma y nivel anteriores y nuevos       | Vuelven la especie y la forma anteriores; el nivel, solo si no cambió después (DT-10) |
| `DIED`                         | causa, detalles, estado y posición anteriores    | Vuelve a su lugar (D-14)                                                              |
| `REVIVED`                      | si la muerte previa estaba registrada            | Vuelve al cementerio sin una muerte nueva                                             |
| `BADGE_OBTAINED`               | clave                                            | Al desmarcar la medalla                                                               |
| `LEAGUE_WON`                   | clave                                            | Al desmarcar el combate                                                               |
| `OBJECTIVE_COMPLETED`          | id y texto                                       | Al desmarcar el objetivo                                                              |
| `RULE_EXCEPTION`               | regla, acción, motivo, situación confirmada      | Junto con el hecho que la causó (`parentId`)                                          |
| `RULES_CHANGED`                | reglas modificadas, modo anterior y nuevo        | No se anula                                                                           |
| `RUN_FINISHED`, `RUN_REOPENED` | resultado                                        | No se anula                                                                           |
| `CORRECTION`                   | qué se corrigió, especie y apodo                 | No se anula                                                                           |

**Reglas**

- El acontecimiento se guarda **en la misma transacción** que el cambio. Si uno falla, no queda ninguno.
- Un acontecimiento no se edita ni se borra: se anula con `voidedAt` y `voidedById`. La anulación ya es el registro de la corrección, así que no crea otro acontecimiento.
- `CORRECTION` se usa solo cuando no hay nada que anular: cambio de especie por edición, eliminación de un Pokémon y anulación de una baja anterior al historial, que no tiene acontecimiento y vuelve a la caja.
- **Eliminar un Pokémon (D-10):** se anulan todos sus acontecimientos vigentes con `voidedById` y se crea una `CORRECTION` con especie y apodo. Todo en la misma transacción que el borrado.
- **Anular una evolución (DT-10):** el nivel anterior vuelve solo si el actual sigue siendo el que dejó esa evolución. Si alguien lo editó después, se conserva la edición.
- **Autor (D-08):** la respuesta incluye el nombre visible actual, unido desde `User`. Con la cuenta eliminada, `actorId` queda en `null`. Ningún autor llega a OBS.
- `data` guarda la etiqueta mínima para que la línea se entienda aunque la fuente cambie. No hay copias completas.
- La consulta oculta los anulados por defecto. Marcar y desmarcar una medalla no ensucia la vista.

### Protección frente al abuso

**[A]** El tamaño del historial no puede impedir una acción legítima. Se **descarta** el tope de 5.000 acontecimientos con `409 QUOTA_EXCEEDED` de la primera versión: como el acontecimiento va en la misma transacción que el cambio, alcanzarlo habría bloqueado capturas y muertes.

Hoy ya limitan el volumen la cuota de 500 Pokémon y 25 partidas y el máximo de 120 escrituras por minuto e IP **[C]**. Una acción legítima agrega pocos acontecimientos. Lo que puede crecer sin aportar nada son los ciclos repetidos: marcar y desmarcar, morir y anular.

Mecanismos implementados en B1.3 **[C]**, con valores y mediciones en el [ADR 0010](../decisions/0010-historial-y-solo-lectura.md):

| Mecanismo                                                                                                    | Por qué no falsea datos                                                    |
| ------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| Límite de **frecuencia** de 60 acciones por minuto, persona y partida, en memoria, con `429` y `Retry-After` | Se rechaza la acción completa antes de guardar. Es temporal y se reintenta |
| Tamaño máximo por campo en cada tipo                                                                         | Acota cada fila, no la cantidad                                            |
| Aviso en el log desde 5.000 por partida                                                                      | Solo informa                                                               |

El límite cuenta solo las acciones que agregan acontecimientos, también las correcciones, y cada una puede dejar 10 como máximo. Anular no cuenta.

**Nunca** se borra ni se compacta un acontecimiento, tampoco los anulados.

### Cálculo de estadísticas

Dos consultas agrupadas: `RunPokemon` por `status` y `RunEvent` no anulados por `type`. Más medallas, Liga y los dos JSONB. No se guarda ningún total **[A]**.

Se llama _último hecho_ al `DIED` o `REVIVED` no anulado de mayor `sequence` de un Pokémon.

```text
muertes = DIED no anulados
        + Pokémon en FAINTED cuyo último hecho no es un DIED (o no tienen ninguno)
        + REVIVED no anulados cuya muerte previa no estaba registrada
```

- El segundo término cuenta las bajas sin acontecimiento propio: las anteriores al MVP y cualquiera que haya guardado la API vieja.
- El tercero evita un error sutil: al revivir una baja anterior al MVP, el Pokémon sale del cementerio y no tiene un `DIED`. Sin ese dato, la muerte **desaparecería** del total. No se crea una muerte retroactiva porque sería inventar un hecho.
- `REVIVED` guarda si la muerte previa estaba registrada, es decir, si el último hecho era un `DIED`.

La fórmula se contrastó con un modelo que recorre todas las combinaciones de morir, morir sin acontecimiento, revivir y anular, de hasta 8 pasos: **2.518 secuencias, sin diferencias [C]**. La primera versión de este documento fallaba en 518, al volver a morir sin acontecimiento después de una resurrección. Es una prueba del cálculo, no del código, que todavía no existe. Los casos que tiene que cubrir la implementación están en los [criterios de aceptación](../product/mvp-release-plan.md#secuencias-de-estadísticas).

`historyComplete` distingue el cero real del desconocido. Con `false`, los totales se muestran como "N o más". Indica si la partida **nació** con historial, no si tiene acontecimientos. Contrato:

| Partida                                             | Valor                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------- |
| Creada por la API nueva con el historial habilitado | `true`, fijado de forma explícita al crearla                        |
| Creada así y todavía sin acontecimientos            | `true`: su cero es real                                             |
| Anterior al MVP                                     | `false`. No cambia al registrar su primer acontecimiento ni después |
| Creada por la API anterior sobre el esquema nuevo   | `false`, por el valor por defecto de la base                        |

El valor por defecto de PostgreSQL es `false` y no cambia. La API todavía no lo fija **[C]**: mover un Pokémon al cementerio aún no deja un `DIED`, así que un `true` sería falso. **B2 es el candidato para activarlo**, al crear la partida, solo después de comprobar que todas las operaciones existentes dejan sus acontecimientos.

### Familias por Pokémon

**[A], D-15.** Las familias de un Pokémon son las de `originSpeciesId` más las de la especie **resultante** de cada `EVOLVED` no anulado.

- `originSpeciesId` se completa al registrar. En los Pokémon anteriores al MVP está vacío y se usa la especie actual; la API lo fija **antes** de su primera evolución. Si no, la familia previa se perdería.
- No se usa la especie de partida que guarda `EVOLVED`: podría ser un dato mal cargado que después se corrigió.
- Corregir la especie sin evoluciones vigentes reemplaza `originSpeciesId`. Con evoluciones vigentes, la corrección alcanza a la última etapa, y el cálculo debe usar la especie corregida en lugar de la original. Cómo representarlo sin editar el acontecimiento es T-4.

## Concurrencia

Implementado **[C]**: `writeToRun` toma el candado, comprueba el permiso (B1.2), rechaza la partida finalizada (B1.3) y respeta la pausa (B1.4). Decisiones en los ADR [0009](../decisions/0009-candado-por-partida.md), [0010](../decisions/0010-historial-y-solo-lectura.md) y [0011](../decisions/0011-pausa-y-recuperacion.md).

**[A], DT-3.** Toda escritura del dominio corre en `ReadCommitted` y empieza igual:

```sql
SELECT "id", "ownerId", "finishedAt" FROM "Run" WHERE "id" = $1 FOR NO KEY UPDATE
```

Después, dentro de la misma transacción: permiso, solo lectura, reglas, cambio, acontecimiento. La [pausa de escrituras](#vuelta-atrás-de-la-api) se comprueba antes de abrir la transacción, en `runWriteTransaction`, así que alcanza también a lo que no pasa por esta función: crear una partida o aceptar una invitación.

El aislamiento importa. En `Serializable`, una transacción que esperó el candado sigue viendo los datos de antes de esperar; en `ReadCommitted` ve los actuales. Comprobado en PostgreSQL 17 **[C]**.

| Operación                                                                          | Candado                           | Partida finalizada             | Con la pausa                                                        |
| ---------------------------------------------------------------------------------- | --------------------------------- | ------------------------------ | ------------------------------------------------------------------- |
| Pokémon, progreso, reglas, configuración, datos de la partida y diseños de overlay | Sí                                | Rechazada                      | Rechazada                                                           |
| Reabrir                                                                            | Sí                                | Permitida                      | Rechazada                                                           |
| Obtener acceso: crear o aceptar una invitación                                     | Sí                                | Rechazada                      | Rechazada                                                           |
| Revocar acceso: quitar un colaborador o cancelar una invitación                    | Sí                                | Permitida                      | Permitida                                                           |
| Salir de la partida                                                                | Sí                                | Permitida                      | Permitida                                                           |
| Revocar o renovar un enlace de OBS                                                 | No: es una sola actualización     | Permitida                      | Permitida                                                           |
| Eliminar la partida                                                                | No: el borrado ya bloquea la fila | Permitida                      | Permitida                                                           |
| Publicar el equipo, automática o manualmente                                       | **No**                            | Permitida: es un dato derivado | Manual: rechazada. Automática: [según el motivo](#pausa-en-la-base) |

- **Colaboración (DT-6).** Con el candado, una escritura del colaborador termina antes de que se lo quite o se rechaza después. Sin él, podía guardarse después de la revocación **[C]**.
- **Aceptar una invitación:** se lee sin bloquear para conocer la partida, se toma el candado y se vuelve a comprobar que siga vigente. Así el orden es siempre partida y después invitación.
- **Publicación (DT-3).** Conserva su transacción `Serializable` y sus reintentos, y nunca toma el candado. Publicar mientras otra transacción lo tiene funciona sin esperar **[C]**.

- `FOR NO KEY UPDATE` y no `FOR UPDATE`: serializa a quienes lo piden y **no** bloquea los `INSERT` de tablas hijas, que toman un bloqueo compartido por su clave foránea. Comprobado en PostgreSQL 17 **[C]**.
- Es un bloqueo de fila: funciona con el pooler de Neon en modo transacción. Los advisory locks de sesión no.
- Dentro de la transacción no se llama a servicios externos ni se publica. SSE y publicación van después del `COMMIT`, como hoy.

| Escenario                                         | Qué lo resuelve                                                                                                                 |
| ------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| Dos registros con una sola posición libre         | Candado: el segundo ve el equipo completo y va a la caja                                                                        |
| Dos encuentros fallidos u objetivos a la vez      | Candado y operaciones **por elemento**; nunca se envía la lista entera                                                          |
| Capturar dos veces en la misma ubicación a la vez | Las reglas se evalúan dentro del candado: el segundo recibe la advertencia                                                      |
| Escribir mientras el propietario finaliza         | El orden lo decide el candado; quien llega después recibe `409 RUN_FINISHED`                                                    |
| Reordenar con un equipo que ya cambió             | La solicitud trae el equipo completo; si no coincide, `409 TEAM_CHANGED`                                                        |
| Dos pestañas editan reglas o un diseño            | `expectedUpdatedAt` en reglas y `expectedDesignVersion` en diseños; si no coincide, `409 STALE_DATA`                            |
| Repetir un alta                                   | El cliente propone el `id`; repetirlo devuelve la existente ([ADR 0012](../decisions/0012-identidad-de-escrituras.md)). En B2.1 |
| Doble clic en evolucionar o morir                 | `expectedRevision`: si el Pokémon ya cambió, `409 POKEMON_CHANGED`. Pendiente en B2                                             |
| Anular mientras otro registra un hecho nuevo      | Candado y comprobación de que sigue siendo el último hecho vigente                                                              |
| Quitar a un colaborador mientras escribe          | Candado en ambas operaciones: lo que llega después de la revocación recibe `404`, como hoy                                      |

### Intercambio de posiciones

Comprobado en PostgreSQL 17 con las mismas restricciones **[C]**:

- Un solo `UPDATE` con `CASE` **falla** con `duplicate key`: el índice único se verifica fila por fila.
- Tampoco se puede dejar la posición en `NULL`: la restricción exige que un Pokémon del equipo tenga posición.
- **Funciona** pasar los afectados a `BOX` y devolverlos a su posición nueva en la misma transacción. Nadie ve el paso intermedio y OBS recibe una sola publicación. No requiere migración.

### Riesgos del candado

- Las esperas ocupan una conexión, y el pool admite 5 **[C]**. Las transacciones deben ser cortas.
- **Tiempos de espera (DT-8, T-12).** Candado 2 s, conexión 3 s y transacción 5 s. Agotarlos responde `503 DATABASE_BUSY` con `Retry-After`, solo cuando consta que no se guardó nada. Si se corta la conexión durante la confirmación, responde `500 WRITE_OUTCOME_UNKNOWN` y no invita a repetir a ciegas (T-8). Mediciones y motivos en el [ADR 0009](../decisions/0009-candado-por-partida.md) **[C]**.
- **Publicación (T-6).** Comprobado sobre el esquema del MVP con ediciones, reordenamientos y publicaciones en paralelo: sin interbloqueos, sin equipos a medio cambiar y con el último estado confirmado publicado **[C]**. El reordenamiento real llega en B2 y repite la prueba.

## API

Orden de despliegue: **la API siempre antes que la web**. Los esquemas son estrictos **[C]**: una web nueva contra la API vieja recibiría `400` por los campos que no conoce.

### Endpoints nuevos

| Método y ruta                                              | Acción requerida            | Notas                                                                                                                    |
| ---------------------------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `PUT /api/runs/:runId/team/order`                          | `managePokemon`             | `{ order: [{ pokemonId, teamSlot }] }`, equipo completo                                                                  |
| `POST …/pokemon/:pokemonId/evolve`                         | `managePokemon`             | `{ expectedRevision, speciesId, pokemonId?, level?, exceptions? }`                                                       |
| `POST …/pokemon/:pokemonId/death`                          | `managePokemon`             | `{ expectedRevision, cause?, details? }`. No genera advertencias                                                         |
| `POST …/pokemon/:pokemonId/revive`                         | `managePokemon`             | `{ expectedRevision, exceptions? }`                                                                                      |
| `DELETE …/pokemon/:pokemonId`                              | `deletePokemon`             | Solo propietario                                                                                                         |
| `POST …/pokemon/:pokemonId/undo`                           | `managePokemon`             | `{ expectedEventId }`: anula el último `DIED`, `REVIVED` o `EVOLVED` vigente. `null` para una baja anterior al historial |
| `GET /api/runs/:runId/history`                             | `view`                      | `cursor` (`sequence`), `limit` (máx. 50), `type`, `pokemonId`, `includeVoided`                                           |
| `GET /api/runs/:runId/stats`                               | `view`                      | Incluye `historyComplete`                                                                                                |
| `GET`, `POST …/failed-encounters`; `PATCH`, `DELETE …/:id` | `view` / `managePokemon`    | Por elemento, con `id` del cliente al crear. `POST` y `PATCH` aceptan `exceptions?`                                      |
| `GET /api/runs/:runId/rules`                               | `view`                      | D-09                                                                                                                     |
| `PUT /api/runs/:runId/rules`                               | `manageRules`               | `expectedUpdatedAt`                                                                                                      |
| `GET`, `POST …/objectives`; `PATCH`, `DELETE …/:id`        | `view` / `manageObjectives` | Solo propietario, también para completar. Con `id` del cliente al crear                                                  |
| `PUT /api/runs/:id/league/:key`                            | `manageBadges`              | `{ defeated }`                                                                                                           |
| `POST /api/runs/:id/finish`, `POST …/reopen`               | `finishRun`                 | `{ outcome }` al finalizar                                                                                               |

### Endpoints modificados

| Endpoint                             | Cambio                                                                                                                       | Cliente viejo                                                                    |
| ------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `POST /api/runs`, `POST …/pokemon`   | **En B2.1:** `id` opcional; `201` si es nueva, `200` si ya existía, `409 ID_CONFLICT` si es de otro ámbito                   | Sin `id` funciona igual que antes                                                |
| `POST …/pokemon`                     | Acepta ubicación, obtención y `exceptions?`. Sin `status`, asigna el lugar                                                   | La web actual siempre envía `status` **[C]**: se respeta durante la transición   |
| `PATCH …/pokemon/:id`                | Acepta ubicación, obtención y `exceptions?`. Cambiar la especie es una corrección                                            | Sus evoluciones quedan como correcciones: no se inventa el hecho                 |
| `PATCH …/pokemon/:id/move`           | Rechaza entrar o salir del cementerio con `422 TRANSITION_REQUIRED`: para eso están `death` y `revive`. Acepta `exceptions?` | No puede mover al cementerio; no se guarda nada. La web se adapta en el mismo PR |
| `GET /api/runs/:id/badges`           | Cada rival suma `key` y `defeated`                                                                                           | Ignora los campos extra **[C]**                                                  |
| `GET /api/runs`, `GET /api/runs/:id` | Suman `outcome` y `finishedAt`. `?include=summary` agrega el resumen                                                         | Ignora los campos extra **[C]**                                                  |
| `PATCH /api/runs/:id`                | Con `finishedAt`, responde `409 RUN_FINISHED`                                                                                | Sigue pudiendo cambiar `status` si no se finalizó con la acción nueva (D-01)     |
| `PUT …/configuration`                | Sin cambios de forma. No toca `rules`                                                                                        | Funciona igual                                                                   |
| CRUD de overlays                     | Suma `widgets` y `expectedDesignVersion` opcionales                                                                          | Guarda `layout` sin pisar `widgets`                                              |
| `GET /api/obs/overlays/:token`       | Suma `widgets` y `widgetData`                                                                                                | Ver [Overlays](#overlays)                                                        |

### Advertencias de reglas

**[A]** Una excepción autoriza solo la acción y la situación que la persona confirmó, y la reevaluación ocurre dentro de la transacción.

Confirmar solo el nombre de la regla no alcanza. Ejemplo: alguien acepta superar "1 captura en Ruta 1" cuando ya había una. Mientras lee el aviso, un colaborador registra otra. La regla es la misma, pero la situación no: ahora sería la tercera.

**Propuesta [P]: huella de la situación**

1. La API evalúa las reglas dentro del candado.
2. Si hay advertencias, responde `409 RULE_CONFIRMATION_REQUIRED` y **no guarda nada**. Cada advertencia trae su texto y una `fingerprint`.
3. La persona confirma y la web repite la misma solicitud con `exceptions: [{ rule, fingerprint, reason? }]`.
4. La API vuelve a evaluar dentro del candado y recalcula las huellas.
5. Decide con el resultado nuevo:

| Resultado                                      | Respuesta                                                    |
| ---------------------------------------------- | ------------------------------------------------------------ |
| Todas las advertencias tienen su huella exacta | Guarda el cambio y un `RULE_EXCEPTION` por cada una          |
| Una huella cambió o apareció una advertencia   | `409` con la lista nueva. No guarda nada                     |
| Una advertencia confirmada ya no existe        | La acción no la necesita: sigue, sin registrar esa excepción |

La huella es un hash de lo que **define** la advertencia: acción, Pokémon afectado, datos enviados que mira la regla, configuración de esa regla y hechos que la causaron (por ejemplo, los ids de las capturas en la ubicación, o el tope de nivel vigente). No incluye datos ajenos, como un apodo: cambiarlos no debe obligar a confirmar de nuevo.

No se guarda en la base ni necesita firma: no es un control de seguridad, porque quien puede actuar siempre puede confirmar. Los campos exactos por regla son T-5.

La evaluación, incluido el tope de nivel vigente, es una función pura en `packages/pokemon`: recibe reglas, estado y acción, y devuelve advertencias. La web puede usarla para anticipar el aviso; la API decide.

**Contratos (DT-7).** Todo endpoint que pueda responder `RULE_CONFIRMATION_REQUIRED` acepta `exceptions`: registrar, editar, mover, evolucionar, revivir y crear o corregir encuentros fallidos. Una prueba recorre las reglas y falla si una advertencia no se puede confirmar en el mismo endpoint.

La web anterior no sabe confirmar advertencias y muestra casi cualquier `409` de Pokémon como "Esa posición del equipo ya está ocupada" **[C]**. No se guarda nada incorrecto, pero en una partida con reglas activas hay que actualizar la página.

Errores comunes nuevos: `ID_CONFLICT`, `POKEMON_CHANGED`, `RUN_FINISHED`, `RULE_CONFIRMATION_REQUIRED`, `TEAM_FULL`, `TEAM_CHANGED`, `STALE_DATA` (todos `409`), `TRANSITION_REQUIRED` (`422`) y `WRITES_PAUSED` (`503`).

### Permisos

Acciones nuevas en `RunAction`: `deletePokemon`, `manageRules`, `manageObjectives` y `finishRun`, todas solo del propietario. El colaborador conserva exactamente sus cuatro acciones actuales. Ampliación expresa: puede **leer** reglas, historial y estadísticas a través de `view`.

Configuración y overlays comparan `ownerId` por su cuenta en lugar de usar `requireRunAction` **[C]**. Es correcto hoy; al sumar el modo de solo lectura conviene pasarlos por la función común para no repetir la regla en diez consultas.

## Tiempo real y publicación

- **Equipo:** sin cambios. Mantiene la copia publicada, la comparación y los reintentos del [ADR 0002](../decisions/0002-publicacion-automatica-equipo.md).
- **Elementos nuevos:** se leen en vivo, como las medallas, salvo lo que defina T-13 para el cementerio.
- **Coherencia entre equipo y cementerio (DT-11).** Un Pokémon no debe verse a la vez en los dos. Con el equipo publicado y el cementerio en vivo eso pasaría entre el cambio y la publicación, y duraría más si la publicación falla. B6 tiene que evaluar alternativas compatibles con el motor actual antes de aceptar cualquier inconsistencia:

  | Alternativa                                                                                 | Qué resuelve                                                               | Qué hay que comprobar                                                          |
  | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
  | Publicar el cementerio junto con el equipo, en la misma transacción y en una columna aparte | Los dos muestran siempre el mismo momento, también si la publicación falla | Que una muerte desde la caja también publique; que `team` no cambie de formato |
  | Leer en vivo y avisar después de intentar publicar                                          | El caso normal, sin cambiar datos                                          | No cubre una publicación fallida                                               |

  Punto de partida: la primera. Los totales que se muestren al lado, como las muertes, siguen el mismo criterio.

- **Evento nuevo `run-data-changed`**, sin datos, para OBS y miembros: Pokémon, progreso, encuentros, objetivos, reglas y ciclo de vida. Se emite después de intentar publicar el equipo. Un `EventSource` ignora los eventos sin escucha, así que los clientes viejos no se ven afectados.
- **Evento nuevo `overlay-changed`** al guardar un diseño (D-13), solo para ese overlay.
- `pokemon-changed` no llega a OBS **[C]**. Una muerte desde la caja no cambia el equipo ni publica: sin `run-data-changed`, el cementerio en pantalla quedaría viejo.
- **Finalizar no debe cancelar una publicación pendiente.** El cambio se guardó antes de finalizar. `TeamSynchronizer` no debe mirar `finishedAt`.
- Costo: cada aviso produce una lectura por fuente de OBS conectada, con un tope de 5 por overlay **[C]**. Las consultas de `widgetData` se hacen solo para los elementos visibles. Una misma acción no debería provocar dos lecturas: agrupar los avisos es parte de T-9.

## Overlays

### El problema

La página de OBS puede quedar abierta semanas con el código viejo. Hoy:

- solo acepta `layout.version === 2` y, si no valida, conserva lo anterior y **reintenta cada 5 s** (`PublicObsOverlayPage.tsx`) **[C]**;
- `upgradeLayout` devuelve `null` ante una versión 3 **y también** ante una clave nueva dentro de la v2. Comprobado ejecutándolo **[C]**;
- con un layout ilegible, la API responde 404 y la página se vacía **sin reintentar** (`run-overlay.service.ts`) **[C]**.

Con un formato v3, los OBS abiertos dejarían de actualizarse. Si además hubiera que volver atrás la API, **los diseños ya guardados en v3 quedarían en blanco en plena transmisión**.

### Solución aprobada (D-04)

`layout` queda congelado en v2. Los elementos nuevos van en la columna `widgets` y viajan como campos aparte:

```jsonc
{
  "layout": { "version": 2 /* igual que hoy */ },
  "pokemon": [],
  "badges": [],
  "widgets": { "version": 1, "order": ["team", "badges", "w1"], "locked": [], "items": [] },
  "widgetData": { "deaths": 4 },
}
```

| Situación                             | Resultado                                                                     |
| ------------------------------------- | ----------------------------------------------------------------------------- |
| OBS viejo, API nueva                  | La validación no mira claves extra del primer nivel **[C]**: todo sigue igual |
| OBS nuevo, API vieja                  | Sin `widgets`: se dibuja como hoy                                             |
| Editor viejo guarda un diseño         | Envía solo `layout`; `widgets` se conserva                                    |
| Vuelta atrás de la API                | La columna se conserva y se ignora; equipo y medallas siguen                  |
| Diseño existente                      | `widgets` es `null`: aspecto idéntico                                         |
| `widgets` ilegible o tipo desconocido | Se omite ese elemento y se registra; nunca 404                                |

**Alternativa descartada: layout v3 con negociación de versión.** Es un formato único y más prolijo, pero obliga a mantener una conversión a v2 para los clientes viejos y no resuelve la vuelta atrás. Se puede unificar más adelante.

**Guardar sin conflictos falsos (DT-9).** Renovar o revocar un enlace de OBS modifica `updatedAt` **[C]**, así que esa fecha no sirve para detectar que otra pestaña cambió el diseño. `designVersion` sube solo al guardar nombre, `layout` o `widgets`.

### Elementos

Cada elemento tiene `id`, `type`, geometría, `visible`, `style` y opciones propias. Reutiliza los grupos `card` y `label` y sus validadores.

`order` define el orden visual e incluye `team` y `badges` como bloques. Sin él vale el actual: equipo y después medallas. `locked` afecta solo al editor.

| Tipo                                                       | Datos públicos                        |
| ---------------------------------------------------------- | ------------------------------------- |
| `cemetery`                                                 | especie, forma, apodo, shiny; total   |
| `levelCap`                                                 | número                                |
| `league`                                                   | nombre, rol, superado                 |
| `objectives`                                               | texto, completado; total              |
| `statObtained`, `statDeaths`, `statFailed`, `statRevivals` | número y si es un mínimo conocido     |
| `rules`                                                    | nombre de la regla o texto propio     |
| `text`                                                     | ninguno: el texto está en el elemento |

`widgetData` se arma con una lista cerrada de campos por tipo y una prueba que falla si aparece una clave no prevista. Autores, causas, motivos e ids internos no entran nunca.

### Editor

- `OverlayCanvas` dibuja su propia versión de cada elemento y `OverlayRenderer` otra **[C]**. Con diez tipos más, esa duplicación llevaría a que el editor muestre algo distinto de OBS. Los elementos nuevos usan **el mismo componente** en ambos; el lienzo solo agrega selección y manijas.
- `RunOverlayEditorPage` tiene 770 líneas y mezcla carga, edición y borrado **[C]**. Se divide en estado (un reductor), barra, listado, lienzo e inspector.
- Sale de `SiteLayout`, conserva la ruta `/app/runs/:id/overlays` y ocupa `100dvh` con paneles de desplazamiento propio.
- A 1366 × 768, con paneles de 240 y 300 px, quedan unos 826 px para el lienzo: una escala cercana al 43 %. Es usable, pero justifica zoom y paneles plegables **[H]**.
- Se avisa al cerrar la pestaña con cambios sin guardar. Hoy no se hace **[C]**.

## Frontend

B7.1 crea el contenedor, las rutas y el menú, y ubica ahí las pantallas actuales. La última columna indica qué bloque completa cada una ([división de B7](../product/mvp-release-plan.md#división-de-b7)).

| Ruta                            | Pantalla                         | Origen                                                    | Bloque      |
| ------------------------------- | -------------------------------- | --------------------------------------------------------- | ----------- |
| `/app`                          | Biblioteca                       | `DashboardPage`, `RunCard`                                | B7.1 y B7.3 |
| `/app/runs/:id`                 | Resumen                          | `RunDetailsPage`, que pasa a contenedor con rutas hijas   | B7.1 y B7.3 |
| `/app/runs/:id/pokemon`         | Pokémon                          | `RunPokemonPanel`, `CreatePokemonForm`, `EditPokemonForm` | B7.2 y B7.3 |
| `/app/runs/:id/progress`        | Medallas, Liga, objetivos, topes | `RunBadgesPanel`                                          | B9          |
| `/app/runs/:id/history`         | Historial                        | Nueva                                                     | B9          |
| `/app/runs/:id/settings`        | Configuración y reglas           | `RunConfigurationPanel`                                   | B9          |
| `/app/runs/:id/collaborators`   | Colaboradores                    | `CollaboratorsPanel`                                      | B7.1        |
| `/app/runs/:id/overlays`        | Editor                           | `RunOverlayEditorPage`                                    | B8          |
| `/obs/:token`, `/invite/:token` | Sin cambios de URL               | —                                                         | —           |

- El contenedor de la partida carga el run y abre **una** conexión en vivo. Si cada pantalla abriera la suya, se gastaría el tope de 10 por usuario **[C]**.
- Los enlaces guardados a `/app/runs/:id` siguen sirviendo; las anclas viejas llevan a la sección equivalente (`#equipo-partida` y `#registrar-pokemon` a Pokémon, `#progreso-partida` a Progreso) y las demás quedan en el Resumen.
- Reordenar usa eventos de puntero, como ya hace el lienzo. No hace falta una dependencia.
- La web se entrega en un único bundle que también descarga OBS (582 kB en la [auditoría](../product/current-state-audit.md)). El catálogo de ubicaciones lo agrandaría: se carga por ruta con `React.lazy`, y `/obs/:token` queda separada.
- La validación de Pokémon rechaza la lista entera ante una clave desconocida (R-2) **[C]**. Las claves nuevas (`locationKey`, `obtainMethod`) deben tolerarse desde el principio. Conviene corregir R-2 en el mismo cambio porque se toca ese validador.

## Catálogos

| Catálogo                                                | Estado                                    | Fuente                                                             |
| ------------------------------------------------------- | ----------------------------------------- | ------------------------------------------------------------------ |
| Especies, formas, objetos, Poké Balls, medallas y topes | Disponible **[C]**                        | —                                                                  |
| Liga                                                    | Disponible; falta `key` por rival **[C]** | Se agrega a mano, por ejemplo `kanto-lorelei`                      |
| Ubicaciones                                             | Falta                                     | PokeAPI: 32 de 38 juegos; español en 3 regiones **[C]**; ver abajo |
| Tipos por forma                                         | Falta                                     | PokeAPI: las 1.351 formas tienen tipo **[C]**                      |
| Familias evolutivas                                     | Falta                                     | PokeAPI: las 1.025 especies tienen familia **[C]**                 |

- Se generan con un script versionado, como los existentes, que falla ante datos incompletos y no escribe nada parcial. La aplicación no consulta PokeAPI en ejecución.
- Los tipos son los actuales. Algunos Pokémon tenían otro tipo en generaciones anteriores: el script debe usar el dato histórico que ofrece PokeAPI o la regla avisará mal **[H]**.
- La unidad es la ubicación (Ruta 1), no sus áreas internas.
- Las claves de ubicación incluyen la región. Si cambia el juego de la partida, las capturas viejas conservan su nombre.
- **Nombres de ubicación (D-05).** Cada entrada guarda sus nombres con el idioma y la fuente, y una lista de nombres alternativos. Se muestra el oficial en español; si no hay una fuente verificada, el que exista, señalado. El script nunca traduce. Ampliar la cobertura en español requiere una fuente citada (T-7).
- El texto libre se compara sin mayúsculas, acentos ni espacios repetidos, contra los nombres del catálogo, los alternativos y otros textos libres. Dos entradas distintas con el mismo nombre no se unen solas.
- Las Ligas incompletas no se amplían (D-16). Solo se agrega `key` a los rivales que ya existen.

## Impacto en partidas existentes

| Dato                 | Después de migrar                                                                              |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| Pokémon y posiciones | Sin cambios; ubicación y obtención vacías                                                      |
| Cementerio           | Sin cambios; cuenta como mínimo conocido de muertes                                            |
| Estado               | Sin cambios. "Completada" y "Abandonada" siguen editables (D-01): `finishedAt` queda en `null` |
| Configuración        | Sin reglas activas; límite de nivel automático e informativo, igual que hoy                    |
| Overlays y enlaces   | Mismos tokens, mismo layout, mismo aspecto                                                     |
| Historial            | Vacío, con el aviso de datos anteriores desconocidos                                           |

La migración no reescribe filas: PostgreSQL 17 agrega columnas opcionales o con un valor constante sin tocar las existentes. Las restricciones `CHECK` sí recorren cada tabla una vez, con un costo bajo para el volumen esperado.

## Vuelta atrás de la API

Que la migración sea aditiva garantiza que la API anterior **lea**. No garantiza que **escriba** bien, porque no conoce las restricciones nuevas:

| Dato            | Qué haría la API anterior con escrituras habilitadas                             |
| --------------- | -------------------------------------------------------------------------------- |
| Solo lectura    | Ignora `finishedAt`: permitiría modificar una partida finalizada                 |
| Reglas          | Las conserva, pero no advierte ni registra excepciones                           |
| Acontecimientos | Conserva los existentes, pero no crea nuevos: evoluciones y muertes sin registro |
| Estadísticas    | Resurrecciones y evoluciones hechas en ese período se perderían para siempre     |
| Diseños         | `layout` y `widgets` se conservan; los elementos nuevos no se ven                |

Marcar después el historial como incompleto no lo repara: solo avisa que falta. Por eso la regla es:

> Desde que la API nueva se despliega en producción, la anterior **nunca** vuelve a correr con escrituras del dominio habilitadas. No hay excepciones, tampoco si parece no haber datos del MVP (DT-1).

Tampoco sirve consultar antes si las tablas nuevas están vacías: una partida creada por la API nueva ya tiene `historyComplete` en `true`, y entre la consulta y el despliegue pueden entrar escrituras.

**Mecanismo [A], DT-1 y DT-5**, sin infraestructura nueva. Implementado en B1.4 **[C]**; nombres, permisos y scripts están en el [ADR 0011](../decisions/0011-pausa-y-recuperacion.md):

1. **Pausa en la API nueva.** La variable de entorno `RUN_WRITES_PAUSED` hace que toda escritura del dominio responda `503 WRITES_PAUSED`. Lectura, login, OBS, SSE y operaciones de seguridad siguen. Es la primera respuesta ante un error que daña datos.
2. **Pausa en la base.** Un script SQL versionado, ejecutado con el rol dueño, quita a `runvista_api` el permiso de escribir las tablas del dominio. Protege aunque el código no conozca la regla, así que permite volver a la API anterior. Otro script lo revierte.

La segunda se probó con el código de `277d0b2`, un rol `runvista_api` y PostgreSQL 17 descartable **[C]**:

| Con la pausa en la base                                               | Resultado                                           |
| --------------------------------------------------------------------- | --------------------------------------------------- |
| Listar partidas y Pokémon; overlay público; crear un usuario          | Funciona                                            |
| Revocar y renovar un enlace de OBS                                    | Funciona: conserva permiso solo sobre esas columnas |
| Quitar un colaborador; eliminar una partida                           | Funciona, con borrado en cascada                    |
| Crear o editar partidas, Pokémon y medallas; guardar diseños; invitar | Rechazado por la base (`42501`)                     |
| Volver a otorgar los permisos                                         | Las escrituras vuelven                              |

Límite: la persona ve un error genérico, porque la API anterior no conoce la pausa.

#### Pausa en la base

Qué cumple, comprobado en B1.4 con el esquema del MVP y roles separados **[C]**:

- **Permisos efectivos.** Quitar permisos no alcanza si el rol los hereda: con `pg_write_all_data`, las escrituras siguieron **[C]**. El script termina comprobando cada tabla y columna con `has_table_privilege` y `has_column_privilege`, y falla si queda alguno de más.
- **Tablas nuevas.** Con los permisos por defecto nacían escribibles; la pausa también los cambia, así que nacen de solo lectura **[C]**. El script se repite después de cada migración, y falla, igual que una integración, si una tabla no está incluida.
- **Transacciones en curso.** Una que ya empezó falla en su siguiente sentencia y se deshace **[C]**, pero puede confirmar si ya había terminado de escribir. Después de quitar los permisos se espera a que terminen las transacciones anteriores del rol. Recién entonces la pausa es efectiva.
- **Restauración.** Un script inverso devuelve los permisos exactos de antes, retira los concedidos por columna y también verifica el resultado.

Lo que sigue permitido necesita permisos puntuales. Cada uno se concedió solo después de probar que hace falta y qué otras escrituras habilita: [matriz completa](../decisions/0011-pausa-y-recuperacion.md#permisos).

**Publicaciones pendientes.** Los reintentos viven en memoria: reiniciar la API los pierde, y sin permiso sobre `RunPublishedTeam` se abandonan **[C]**. En los dos casos OBS conserva el equipo anterior. Por defecto la pausa las suspende; al reanudar, `reconcile-teams` vuelve a publicar los equipos atrasados.

**Alternativa descartada:** disparadores en la base que rechacen escrituras en partidas finalizadas. Cubren solo ese caso, no las reglas ni el historial, y duplican lógica en SQL.

El procedimiento paso a paso está en el [plan de lanzamiento](../product/mvp-release-plan.md#recuperación).

## Riesgos técnicos

| Riesgo                                            | Prob. | Impacto | Mitigación                                                                                                                                         |
| ------------------------------------------------- | ----- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| Un overlay en uso queda en blanco                 | Baja  | Alto    | `layout` congelado; pruebas con el cliente y los layouts de `277d0b2`                                                                              |
| La web se publica antes que la API                | Alta  | Medio   | Hoy ambos servicios despliegan `main` a la vez **[C]**: retener Netlify ([plan](../product/mvp-release-plan.md#lanzamiento))                       |
| Datos de ubicaciones incompletos o en otro idioma | Alta  | Medio   | Texto libre siempre; idioma señalado (D-05)                                                                                                        |
| Esperas del candado agotan el pool                | Baja  | Medio   | Transacciones cortas, tiempos explícitos y `503` reintentable; prueba con 10 escrituras simultáneas                                                |
| Advertencias demasiado frecuentes                 | Media | Medio   | Avisar solo al cruzar el tope de nivel; revisar en local                                                                                           |
| Estadísticas incorrectas tras anular o eliminar   | Media | Medio   | Una única función de cálculo, probada por secuencias de acciones                                                                                   |
| Datos privados en un overlay                      | Baja  | Alto    | Lista cerrada de campos y prueba de claves                                                                                                         |
| Editor y OBS muestran cosas distintas             | Media | Medio   | Componentes compartidos                                                                                                                            |
| La API anterior escribe sobre datos nuevos        | Baja  | Alto    | Siempre con las escrituras en pausa: [vuelta atrás](#vuelta-atrás-de-la-api)                                                                       |
| Algo que solo existe en la nube falla al publicar | Media | Medio   | No hay staging: ensayo local, API antes que web y verificación por etapas ([plan](../product/mvp-release-plan.md#qué-no-se-puede-probar-en-local)) |
| Rama de integración muy larga                     | Media | Medio   | Bloques chicos; traer `main` después de cada corrección                                                                                            |

## Fuera de alcance técnico

No se agregan dependencias, Redis, colas, más instancias, tareas periódicas ni almacenamiento de archivos. Tampoco se crea un paquete genérico de contratos: es deuda conocida, y resolverla ahora agrandaría cada bloque.

Tampoco se crea infraestructura: ni proyectos de Neon, servicios de Northflank, sitios de Netlify, dominios ni aplicaciones de Twitch (D-17).

Al implementar, cada decisión con efecto duradero se registra como ADR: historial, candado por partida, reglas, extensión de overlays y vuelta atrás.

## Decisiones técnicas aprobadas

Aprobadas el 2026-12-27 después de la revisión. Su implementación se verifica en el bloque indicado.

| ID    | Decisión                                                                                                           | Bloque  |
| ----- | ------------------------------------------------------------------------------------------------------------------ | ------- |
| DT-1  | Volver a la API anterior exige siempre pausar las escrituras del dominio                                           | B1, B10 |
| DT-2  | `RunEvent` tiene una secuencia creciente, asignada con el candado tomado. Define el último hecho y la paginación   | B1      |
| DT-3  | El candado usa `ReadCommitted`. La publicación del equipo queda fuera y conserva su aislamiento                    | B1      |
| DT-4  | Los datos sintéticos del esquema anterior se generan con SQL parametrizado, sobre una base descartable marcada     | B0      |
| DT-5  | La pausa se valida por permisos efectivos y contempla seguridad, publicaciones pendientes y transacciones en curso | B1      |
| DT-6  | Las operaciones de colaboración usan el candado y distinguen obtener acceso, revocarlo y salir                     | B1      |
| DT-7  | Todo endpoint que pueda advertir acepta `exceptions`                                                               | B4      |
| DT-8  | Tiempos de espera explícitos; el agotamiento del pool y los conflictos son reintentables                           | B1      |
| DT-9  | Renovar un enlace de OBS no provoca un conflicto al guardar el diseño                                              | B6      |
| DT-10 | Anular una evolución no pisa un nivel editado después                                                              | B2      |
| DT-11 | Se prioriza la coherencia visual entre equipo y cementerio                                                         | B6      |
| DT-12 | Las migraciones usan conexión directa. PgBouncer se ensaya solo con la API                                         | B10     |

## Detalles por resolver

No son decisiones de producto y no bloquean el inicio. Cada uno se cierra con una justificación en el PR de su bloque. Si la solución cambiara algo de la especificación, vuelve a aprobación.

| ID   | Detalle                                                                                                                                                                     | Punto de partida                                                                                                                                 | Bloque |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------ |
| T-1  | Protección del historial frente al abuso                                                                                                                                    | **Resuelto en B1.3**: [ADR 0010](../decisions/0010-historial-y-solo-lectura.md)                                                                  | B1     |
| T-2  | Pausa de escrituras: nombre, permisos puntuales, espera de transacciones y scripts                                                                                          | **Resuelto en B1.4**: [ADR 0011](../decisions/0011-pausa-y-recuperacion.md)                                                                      | B1     |
| T-3  | Cantidad máxima de encuentros fallidos en JSONB                                                                                                                             | Debe superar con holgura las ubicaciones del juego que más tenga                                                                                 | B2     |
| T-4  | Cómo corregir la especie de un Pokémon con evoluciones vigentes                                                                                                             | La `CORRECTION` indica qué acontecimiento corrige                                                                                                | B2     |
| T-5  | Campos de la huella de cada regla                                                                                                                                           | [Advertencias](#advertencias-de-reglas)                                                                                                          | B4     |
| T-6  | Convivencia del candado con la publicación sobre el esquema del MVP                                                                                                         | **Resuelto en B1.2**: [riesgos del candado](#riesgos-del-candado)                                                                                | B1     |
| T-7  | Fuentes verificables para más ubicaciones en español; tipos históricos por generación                                                                                       | PokeAPI y nombre original señalado                                                                                                               | B3     |
| T-8  | Repetición de un registro por corte de red o doble envío                                                                                                                    | **Resuelto para las altas en B2.1**, sin integrar: [ADR 0012](../decisions/0012-identidad-de-escrituras.md). Las transiciones, en el resto de B2 | B2     |
| T-9  | Límites de elementos por overlay, costo de lectura de `widgetData` y agrupación de avisos                                                                                   | Valores iniciales de la especificación                                                                                                           | B6     |
| T-10 | Usabilidad del editor a 1366 × 768                                                                                                                                          | Paneles plegables y zoom                                                                                                                         | B8     |
| T-11 | Retener la publicación de Netlify y pausar el despliegue automático de Northflank en los planes actuales                                                                    | Confirmar en sus paneles, sin contratar nada                                                                                                     | B10    |
| T-12 | Valores de los tiempos de espera y respuesta reintentable                                                                                                                   | **Resuelto en B1.2**: [ADR 0009](../decisions/0009-candado-por-partida.md)                                                                       | B1     |
| T-13 | Cómo mantener coherentes equipo y cementerio en OBS                                                                                                                         | [Publicar ambos juntos](#tiempo-real-y-publicación)                                                                                              | B6     |
| T-14 | Casos ambiguos de Pokémon: evolucionar en el cementerio; qué deshace `undo` si la última muerte no tiene acontecimiento                                                     | Anular primero el hecho más reciente                                                                                                             | B2     |
| T-15 | Casos ambiguos de reglas: agregar o corregir una ubicación al editar; si un shiny ya capturado consume la oportunidad; si anular evalúa reglas; excepciones sin hecho padre | Advertir solo ante una acción nueva                                                                                                              | B4     |
| T-16 | Reglas cuando todavía no se eligió el juego, o si la web anterior cambia `challengeType`                                                                                    | `rules` manda sobre la etiqueta                                                                                                                  | B4     |

## Hipótesis por comprobar

No están verificadas y no se dan por ciertas.

| Hipótesis                                                                                                                                                                                              | Cómo se comprueba                           | Bloque                     |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- | -------------------------- |
| ~~Netlify y Northflank no publican ni crean previews de la rama de integración o sus PR~~ **Comprobado 2026-12-27**: Netlify publica solo `main`, sin previews de PR; Northflank construye solo `main` | En sus paneles, antes de subir la rama      | B0                         |
| `runvista_api` no hereda permisos de escritura en Neon                                                                                                                                                 | Consulta de permisos efectivos y membresías | B10, antes del lanzamiento |
| ~~La pausa funciona con las tablas y la secuencia del MVP~~ **Comprobado en B1.4**                                                                                                                     | Integración con el rol de la API (E-5)      | B1                         |
| Los planes actuales permiten retener la publicación (T-11)                                                                                                                                             | En sus paneles                              | B10                        |
| El candado se comporta igual con PgBouncer                                                                                                                                                             | E-10                                        | B10                        |
| PokeAPI da los tipos históricos por generación (T-7)                                                                                                                                                   | Script de catálogos                         | B3                         |

## Trazabilidad de la revisión

Revisión independiente del 2026-12-27. El bloque indicado responde por cerrar cada hallazgo.

| Hallazgo                              | Dónde quedó                                    | Bloque              |
| ------------------------------------- | ---------------------------------------------- | ------------------- |
| REV-1. Vuelta atrás sin pausa         | DT-1                                           | Cerrado en B1.4     |
| REV-2. Orden de los acontecimientos   | DT-2                                           | Cerrado en B1.3     |
| REV-3. Candado y aislamiento          | DT-3, T-6                                      | Cerrado en B1.2     |
| REV-4. Dependencias entre bloques     | [Plan](../product/mvp-release-plan.md#bloques) | Resuelto en el plan |
| REV-5. Datos sintéticos               | DT-4                                           | B0                  |
| REV-6. Pausa y permisos               | DT-5, T-2                                      | Cerrado en B1.4     |
| REV-7. Revocación concurrente         | DT-6                                           | Cerrado en B1.2     |
| REV-8. `exceptions` en los contratos  | DT-7                                           | B4                  |
| REV-9. Migraciones y pooler           | DT-12                                          | B10                 |
| REV-10. Tiempos de espera             | DT-8, T-12                                     | Cerrado en B1.2     |
| REV-11. Equipo y cementerio           | DT-11, T-13                                    | B6                  |
| REV-12. Conflicto falso al guardar    | DT-9                                           | B6                  |
| REV-13. Nivel al anular una evolución | DT-10                                          | B2                  |
| REV-14. Despliegues accidentales      | [Hipótesis](#hipótesis-por-comprobar)          | B0                  |
| REV-15. Permisos efectivos en Neon    | [Hipótesis](#hipótesis-por-comprobar)          | B10                 |
