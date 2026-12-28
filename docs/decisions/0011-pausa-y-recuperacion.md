# 0011. Pausa de escrituras y recuperación

- **Estado:** aceptada
- **Fecha:** 2026-12-27

## Contexto

La API anterior no conoce la partida finalizada, las reglas ni el historial. Por eso nunca vuelve a correr con las escrituras habilitadas (DT-1). Hacía falta frenar las escrituras de dos formas: rápido, desde la API nueva, y sin depender del código, desde la base. También quedaba pendiente de B1.1 proteger el historial de su propio rol de ejecución.

## Decisión

### Pausa en la API

- `RUN_WRITES_PAUSED` admite exactamente `true` o `false`, y sin declarar está desactivada. Cualquier otro valor impide arrancar: un `1` ignorado haría creer que hay pausa.
- Se comprueba en `runWriteTransaction`, antes de pedir una conexión. Toda escritura queda rechazada salvo que declare `allowPaused`, así que una operación nueva nace protegida. La publicación manual, que tiene su propia transacción, lo comprueba aparte.
- `allowPaused` es distinto de `allowFinished`: reabrir se permite en una partida finalizada, pero no con la pausa. Solo lo usan quitar un colaborador, salir y cancelar una invitación.
- Responde `503 WRITES_PAUSED`, sin `Retry-After`: la levanta una persona. No hay ruta que la cambie.
- Rige al reiniciar. Durante un despliegue gradual, la instancia que se va sigue escribiendo hasta cerrarse.

### Pausa en la base

Los scripts están en [`infra/postgres`](../../infra/postgres) y se ejecutan con el rol dueño y la conexión directa:

| Archivo              | Qué hace                                                                                       |
| -------------------- | ---------------------------------------------------------------------------------------------- |
| `permissions.sql`    | Matriz de permisos y funciones temporales. No cambia nada; se carga antes de los demás         |
| `pause-writes.sql`   | Aplica los permisos de la pausa y los verifica                                                 |
| `confirm-pause.sql`  | Verifica, espera las transacciones anteriores y vuelve a verificar. Responde `PAUSE EFFECTIVE` |
| `restore-writes.sql` | Aplica los permisos normales y los verifica. También se usa después de cada migración          |
| `verify-normal.sql`  | Solo comprueba los permisos normales                                                           |

- **Todo o nada.** Cada cambio parte de cero, en una transacción que termina verificando. Si algo no cierra, no queda ningún cambio. Por eso se puede repetir.
- **Permisos efectivos.** Compara lo que la API puede hacer con la matriz, de más y de menos: por tabla y por columna, en cada rol al que pertenece aunque no herede de él, y contando `PUBLIC`, `pg_write_all_data`, propiedad y superusuario. También revisa secuencias, funciones `SECURITY DEFINER` y permisos por defecto de cualquier creador.
- **No corrige lo ajeno.** Una membresía o un permiso de `PUBLIC` se informa y el script falla. Lo resuelve una persona.
- **Tablas nuevas.** Durante la pausa nacen de solo lectura. Una que no esté en la matriz hace fallar la verificación, también en las integraciones.

### Permisos

| Tabla              | Normal                                                                | Con la pausa                                                      | Para qué queda                        |
| ------------------ | --------------------------------------------------------------------- | ----------------------------------------------------------------- | ------------------------------------- |
| `Run`              | Lectura y escritura                                                   | `DELETE`, `UPDATE (updatedAt)`                                    | Eliminar la partida; tomar el candado |
| `RunParticipant`   | Lectura y escritura                                                   | `DELETE`                                                          | Quitar un colaborador; salir          |
| `RunInvitation`    | Lectura y escritura                                                   | `UPDATE (revokedAt)`                                              | Cancelar una invitación               |
| `RunOverlay`       | Lectura y escritura                                                   | `UPDATE (obsPublicId, obsTokenHash, updatedAt)`                   | Renovar y revocar el enlace de OBS    |
| `RunPublishedTeam` | Lectura y escritura                                                   | Lectura. Con `publishing = keep`: `INSERT` y `UPDATE` de la copia | Terminar publicaciones pendientes     |
| `RunEvent`         | `INSERT` sin `sequence` ni anulación; `UPDATE (voidedAt, voidedById)` | Lectura                                                           | —                                     |
| Demás del dominio  | Lectura y escritura                                                   | Lectura                                                           | —                                     |
| `User`             | Lectura y escritura                                                   | `INSERT`, `UPDATE (displayName, updatedAt)`                       | Iniciar sesión                        |
| `Session`          | Lectura y escritura                                                   | Lectura y escritura                                               | Iniciar y cerrar sesión               |

- **El candado.** `FOR NO KEY UPDATE` exige `UPDATE` sobre alguna columna. `updatedAt` es la menos dañina: solo ordena el listado y se muestra como fecha. `id` no sirve, porque se propagaría a todas las tablas.
- **`User` se limita aunque no sea del dominio.** Borrar un usuario o cambiar su `id` se propaga, con los permisos del dueño, a partidas, colaboradores, invitaciones e historial. Ningún código lo hace hoy.
- Cada excepción se probó quitándola: la operación correspondiente falla.

### Historial y `sequence`

`GENERATED ALWAYS AS IDENTITY` no alcanza. Rechaza un valor elegido en un `UPDATE`, pero admite `INSERT ... OVERRIDING SYSTEM VALUE` y `UPDATE ... SET sequence = DEFAULT`, que mueve un hecho al final. Con los permisos por defecto actuales, la API podía hacerlo. Lo que protege el orden son los permisos: `sequence` no figura en ninguno, no hay `DELETE` y tampoco acceso a la secuencia. Eliminar una partida conserva la cascada, porque la ejecuta el dueño de la tabla.

### Transacciones en curso

Quitar un permiso frena la próxima sentencia, no un `COMMIT` pendiente. `confirm-pause.sql` anota las transacciones abiertas del rol de la API y espera a que terminen, 30 segundos por defecto. Hasta entonces responde `NOT PAUSED`.

- Las identifica por su `virtualxid` en `pg_locks`. `pg_stat_activity.xact_start` no sirve: quien no es miembro del otro rol lo ve vacío, y parecería que no hay ninguna.
- Si no terminan, lo primero es detener la API. Cortarlas es una opción explícita (`terminate = api`), que alcanza solo a ese rol y a esa base.
- Las de otros roles no se tocan ni se esperan: el resultado dice cuántas hay. Pueden escribir, porque la pausa solo limita a la API; revisarlas es tarea de quien opera.
- **Ante la duda, no hay pausa.** Una sesión cuyo rol o base no se puede saber se espera como si fuera de la API, y nunca se corta. Sin permiso para leer `pg_locks` o `pg_stat_activity`, falla.
- Se niega a responder dentro de la transacción que pausa (`psql --single-transaction`): ahí los permisos ya se ven cambiados, pero los demás siguen escribiendo hasta el `COMMIT`.
- **Transacciones preparadas** (`PREPARE TRANSACTION`): no tienen sesión y pueden confirmarse en cualquier momento. Si el rol de la API tiene alguna, falla y hay que resolverla a mano. Se buscan después de cada lectura de `pg_locks`, también la última: una transacción abierta puede prepararse durante la espera, y ahí deja de figurar entre las pendientes sin haber terminado. Se comprobó en local con `max_prepared_transactions = 5`. PostgreSQL las trae desactivadas, también en CI, donde la integración informa que no las comprobó. En Neon no se verificó.

### Publicaciones pendientes

- **Por defecto se suspenden.** Si el motivo es un equipo mal guardado, publicarlo lo llevaría a la transmisión.
- **`publishing = keep`** permite publicar durante la pausa, si los equipos guardados son confiables. No recupera por sí solo lo pendiente: activar `RUN_WRITES_PAUSED` reinicia la API y pierde los reintentos. Con `keep`, la reconciliación se ejecuta durante la pausa; suspendidas, se niega a publicar.
- Los reintentos viven en memoria: se pierden al reiniciar o se abandonan sin permiso. OBS conserva el equipo anterior.
- **Reconciliación:** `node dist/reconcile-teams.js`, a mano, después de restaurar o durante la pausa con `keep`. No depende de `RUN_WRITES_PAUSED`. Compara cada equipo guardado con el publicado y copia los que difieren. No registra acontecimientos ni toca la partida, y repetirla no cambia nada. Usa la misma transacción serializable que la publicación automática: si las dos coinciden, una reintenta con el equipo actual. Si alguna partida falla, sigue con las demás, responde `RECONCILIATION INCOMPLETE` y termina con error. Los overlays abiertos se actualizan al reconectarse, cuando se reinicia la API.

### Reanudar

`restore-writes.sql` exige `previous_api = stopped` si hay una pausa. La base no puede saber qué versión corre: es una declaración de quien opera, no una comprobación.

### Orden de recuperación

1. Pausar la API (`RUN_WRITES_PAUSED=true`).
2. Restringir PostgreSQL (`pause-writes.sql`).
3. Drenar y confirmar (`confirm-pause.sql`), hasta `PAUSE EFFECTIVE`.
4. Volver a la API anterior, solo si hace falta.
5. Regresar a la API nueva, todavía en pausa.
6. Restaurar los permisos normales (`restore-writes.sql`) y comprobarlos por separado (`verify-normal.sql`).
7. Reconciliar las publicaciones, hasta `Reconciliation complete`.
8. Desactivar la pausa de la API.

PostgreSQL no puede comprobar, y queda a cargo de quien opera:

- qué versión de la API corre, y que no quede ninguna instancia de la anterior;
- que `RUN_WRITES_PAUSED` rija en todas las instancias, y que el despliegue automático esté detenido;
- si los equipos guardados son confiables, para elegir `keep`;
- qué hacen las transacciones abiertas de otros roles;
- que cada script se ejecutó sobre la base correcta.

## Consecuencias

- **Después de cada migración, y antes de habilitar escrituras, es obligatorio** ejecutar `restore-writes.sql` y `verify-normal.sql` (o repetir la pausa, si está activa). `verify-normal.sql` no cambia nada y se puede ejecutar solo, en cualquier momento. Integrarlo al despliegue es de B10. Una tabla nueva tiene que sumarse a la matriz.
- Límites de los permisos por columna. Con la pausa, SQL directo del rol de la API todavía podría:
  - volver a dejar en vacío `revokedAt`, o cancelar cualquier invitación;
  - cambiar o intercambiar enlaces de OBS, y las fechas `updatedAt`;
  - borrar participaciones, incluida la del dueño, o partidas enteras.

  Ninguna operación de la aplicación lo hace: `revokedAt` solo recibe la fecha actual y cada borrado filtra por partida y dueño.

- En funcionamiento normal, borrar un Pokémon o un usuario vacía su referencia en el historial, y cambiar un `id` se propagaría. Es el efecto de las claves foráneas; el tipo, los datos, la fecha y el orden no cambian.
- Con la pausa en la base y sin la de la API, la persona ve un error genérico.

## Alternativas descartadas

- **Un interruptor en la base o un endpoint administrativo.** Agregan una lectura por escritura o una superficie de ataque, y la API anterior no los conoce.
- **Permisos por columna en `Run` y `RunPokemon` en funcionamiento normal**, para impedir cambios de `id`. Cada columna nueva sin permiso explícito haría fallar la API.
- **Una cola o una tarea periódica para las publicaciones.** Es infraestructura nueva para un caso que se resuelve con una comparación.

## Comprobado y pendiente

Con PostgreSQL 17, roles separados y la API de `277d0b2` ejecutada de verdad: [validación](../architecture/validation.md). Falta en Neon, y es de B10: membresías reales de `runvista_api`, quién es dueño de cada tabla, si se admiten transacciones preparadas, el procedimiento con el pooler y si `runvista_owner` puede cortar sesiones.
