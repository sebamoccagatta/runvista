# MVP Pokémon: plan de implementación y lanzamiento

Fecha: 2026-12-27. B0 está integrado en `release/pokemon-mvp`. B1 está en curso: B1.1 (modelo de datos y E-1), B1.2 (candado, autorización y tiempos de espera) y B1.3 (historial, solo lectura y T-1) están integrados, y B1.4 (pausa y recuperación) espera revisión. B2 es el candidato para activar `historyComplete`, si se comprueba que todas las operaciones registran sus hechos.

**Aprobado (D-17):** rama de integración, bloques por PR, validación en local y en GitHub Actions, un único PR final hacia `main` y publicación del MVP completo. **No hay staging en la nube** ni se crea infraestructura: ni proyectos de Neon, servicios de Northflank, sitios de Netlify, dominios ni aplicaciones de Twitch.

**Aprobado tras la revisión técnica:** la división en bloques, sus dependencias y las [decisiones técnicas](../architecture/pokemon-mvp.md#decisiones-técnicas-aprobadas).

**Propuesto:** la configuración de la rama y los pasos de lanzamiento y recuperación. Se ajustan sin cambiar el alcance.

El comportamiento está en la [especificación](pokemon-mvp.md) y el diseño técnico en la [arquitectura del MVP](../architecture/pokemon-mvp.md).

## Bloques

Cada bloque es uno o varios PR chicos hacia `release/pokemon-mvp`. El tamaño es relativo. Los T-n son [detalles por resolver](../architecture/pokemon-mvp.md#detalles-por-resolver).

| Bloque  | Contenido                                                                                                                                                                                                                        | Depende de           | Tamaño | Decisiones                   | Detalles            |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------- | ------ | ---------------------------- | ------------------- |
| **B0**  | Rama de integración, CI y protección; comprobación de despliegues; datos sintéticos en SQL y guía del entorno local                                                                                                              | —                    | S      | D-17                         | —                   |
| **B1**  | Migración con la secuencia del historial, candado por partida, tiempos de espera, permisos nuevos, historial, colaboración y solo lectura en la función común, pausa de escrituras y sus scripts, `select` explícito en partidas | B0                   | L      | D-01, D-02, D-04, D-11       | T-1, T-2, T-6, T-12 |
| **B2**  | API de Pokémon: asignación automática, reordenar, evolucionar, morir, revivir, anular, eliminar, ubicación y encuentros fallidos                                                                                                 | B1                   | L      | D-10, D-14                   | T-3, T-4, T-8, T-14 |
| **B3**  | Catálogos: ubicaciones con nombres alternativos, tipos, familias y claves de la Liga                                                                                                                                             | B0                   | M      | D-05                         | T-7                 |
| **B4**  | Reglas: seis modalidades, formas que consumen captura, configuración y cálculo del tope de nivel, evaluación, advertencias con huella y excepciones                                                                              | B2, B3, B5a          | L      | D-03, D-06, D-07, D-09, D-15 | T-5, T-15, T-16     |
| **B5a** | Liga, objetivos, finalizar y reabrir                                                                                                                                                                                             | B1, B3               | M      | D-01, D-11                   | —                   |
| **B5b** | Consulta de límites de nivel, historial con autores, estadísticas y resumen de partidas (`?include=summary`)                                                                                                                     | B2, B4, B5a          | M      | D-07, D-08                   | —                   |
| **B6**  | Elementos de overlay: formato, datos públicos, eventos SSE, actualización al guardar y renderizado                                                                                                                               | B4, B5b              | L      | D-04, D-13                   | T-9, T-13           |
| **B7**  | Navegación contextual, biblioteca con resumen y sección Pokémon con sus modales y advertencias                                                                                                                                   | B2, B3, B4, B5a, B5b | L      | —                            | —                   |
| **B8**  | Editor de overlays a pantalla completa, con capacidades reducidas en pantallas pequeñas                                                                                                                                          | B6                   | L      | D-12                         | T-10                |
| **B9**  | Progreso, historial, resumen, configuración y reglas en la web                                                                                                                                                                   | B4, B5a, B5b, B7     | M      | D-03, D-06, D-08, D-09       | —                   |
| **B10** | Landing, documentación, ensayo local completo, PR final y lanzamiento                                                                                                                                                            | Todos                | M      | D-17                         | T-11                |

D-16 no aparece porque ampliar las Ligas incompletas quedó pospuesto.

**Dependencias entre B4 y B5.** El tope automático de B4 usa los combates de la Liga ya superados, que aporta B5a. B5b necesita las muertes de B2 y las excepciones y el tope de B4. Por eso B5 va en dos partes: con una sola, B4 y B5 dependerían uno del otro.

**Caminos más largos:** B0 → B1 → B2 → B4 → B5b y, desde ahí, B6 → B8 o B7 → B9, hasta B10. B0 → B3 → B5a → B4 también tiene que estar listo a tiempo.

**En paralelo:** B3 puede empezar junto con B1. Después, B2 y B5a. Al cerrar B5b, overlays (B6 y B8) y web (B7 y B9).

**Orden recomendado:** B0 y enseguida B1. B1 fija el modelo, el candado, el historial y la pausa de escrituras, de los que depende casi todo.

## Ramas y CI

```text
main (producción) ◄──────── PR final (squash) ──────── release/pokemon-mvp
   │                                                        ▲         ▲
   └─ fix/... ─► main ─► sync/main-... (merge commit) ──────┘         │
                                                                      │
                              feat/... ─► PR (squash) ────────────────┘
```

### Configuración actual

Consultada en GitHub el 2026-12-27:

- `Protect main` alcanza solo a la rama por defecto. Admite **solo squash**, exige la rama **al día** y los tres checks: `Quality Checks`, `Database Integrations` y `Dependency Audit`.
- El repositorio admite squash, merge commit y rebase. La restricción es del ruleset, así que otras ramas pueden usar merge commit.
- `ci.yml` corre solo en PR y pushes a `main`.

### Rama de integración

1. **Antes de subir la rama**, comprobar en los paneles que Northflank solo despliega `main` y que Netlify no tiene activos los previews ni los despliegues de otras ramas. Un preview usaría la API de producción, porque la toma de `netlify.toml`. Si algo está activo, el propietario lo desactiva primero.
2. Crear `release/pokemon-mvp` desde `main`, con autorización.
3. Primer PR hacia ella: sumar la rama a los dos filtros de `ci.yml`. Como GitHub usa el workflow del propio PR, los tres checks ya corren ahí. No hace falta tocar `main`.
4. **Antes de integrar ese PR**, crear un ruleset para la rama con los tres checks obligatorios, rama al día, sin borrado ni push forzado, y con **squash y merge commit** permitidos.
5. Confirmar que ni la rama ni el PR generaron un despliegue o un preview.

### Cómo entra cada cambio

| Cambio                        | Origen → destino                        | Tipo de merge    |
| ----------------------------- | --------------------------------------- | ---------------- |
| Funcionalidad                 | `feat/...` → `release/pokemon-mvp`      | Squash           |
| Corrección urgente            | `fix/...` desde `main` → `main`         | Squash           |
| Traer `main` a la integración | `sync/main-...` → `release/pokemon-mvp` | **Merge commit** |
| MVP completo                  | `release/pokemon-mvp` → `main`          | Squash           |

**Sincronizar `main` con la rama de integración**, el mismo día de cada corrección urgente:

1. Crear `sync/main-<fecha>` desde `release/pokemon-mvp`.
2. Traer `main` con `git merge` y resolver los conflictos ahí.
3. Abrir el PR hacia `release/pokemon-mvp` y elegir **Create a merge commit**.

Dos trampas, comprobadas en un repositorio temporal:

- **Con squash en la sincronización**, Git no recuerda qué se integró. El mismo conflicto vuelve a aparecer en la siguiente y la rama nunca queda al día con `main`, así que el ruleset bloquearía el PR final.
- **Un PR directo de `main` hacia la rama** no sirve: `main` no contiene los commits de la integración y la exigencia de rama al día lo rechaza. Por eso hace falta la rama intermedia.

Con merge commit, el squash final quedó limpio y con el mismo contenido que la rama.

**PR final.** Será grande por definición. El código se revisa en cada bloque; el PR final valida la integración. Al ser squash, el MVP queda como un solo commit en `main`. La rama se conserva como referencia hasta terminar la observación y después **no se reutiliza**: su historia ya no coincide con la de `main`.

**Mientras tanto,** ninguna funcionalidad del MVP entra a `main`. Las correcciones urgentes de producción siguen su flujo normal.

## Entorno de desarrollo y validación

| Pieza              | Qué se usa                                                                                                                                               |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Desarrollo         | `pnpm dev`: web en `localhost:5173`, API en `127.0.0.1:3211` y el PostgreSQL de [compose](../../infra/compose.yaml)                                      |
| Integraciones      | PostgreSQL 17 descartable en Docker, según [validación](../architecture/validation.md#integraciones-con-postgresql)                                      |
| Ensayos            | Otra base descartable `runvista_test_*`, con datos sintéticos. Nunca una copia de producción                                                             |
| CI                 | Los tres checks de GitHub Actions, en cada PR hacia la rama y hacia `main`                                                                               |
| OBS                | OBS Studio local, con una fuente de navegador hacia `http://localhost:5173/obs/<token>`                                                                  |
| Login              | La configuración de Twitch para desarrollo que ya exista. Los ensayos con dos cuentas usan sesiones sintéticas creadas por script en la base descartable |
| Orígenes separados | Compilar la web con `VITE_API_URL=http://localhost:3211`. Reproduce CORS y cookies entre dos orígenes del mismo sitio, como en producción                |

`netlify.toml` no cambia: sigue apuntando a la API de producción y solo lo usa el sitio de producción.

**Script de datos sintéticos (B0).** Crea siempre los mismos usuarios, partidas, Pokémon en cada estado, medallas y overlays v1 y v2, con el esquema de `277d0b2`.

- Usa **SQL parametrizado**, no los modelos de Prisma: un cliente generado con el esquema nuevo falla sobre el anterior (`P2022`, comprobado).
- Se conecta con `openTestDatabase()`: solo escribe en una base local, vacía al prepararse y marcada como descartable. Nunca usa `DATABASE_URL`.
- B0 también define cómo preparar esa base: marcarla con el mecanismo actual, aplicar solo las 14 migraciones existentes y sembrar. Las migraciones del MVP se aplican después (E-1). Las protecciones no se relajan.

### Escenarios locales reproducibles

Reemplazan los ensayos en staging. La versión anterior se obtiene con un `git worktree` en `277d0b2`.

| ID   | Escenario               | Pasos resumidos                                                                                                                               | Resultado esperado                                                                                     | Automático |
| ---- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------ | ---------- |
| E-1  | Migrar datos previos    | Base en el esquema anterior con datos sintéticos → aplicar todas las migraciones                                                              | Mismos datos, sin reglas activas ni acontecimientos                                                    | CI         |
| E-2  | API nueva, web anterior | Web de `277d0b2` contra la API nueva                                                                                                          | Login, equipo, medallas y configuración funcionan                                                      | Parcial    |
| E-3  | OBS abierto de antes    | OBS Studio con la página de `277d0b2` → reemplazar la API por la nueva → cambiar equipo y medallas                                            | Se reconecta y sigue actualizando, sin quedar en blanco                                                | Manual     |
| E-4  | Despliegue en vivo      | Reiniciar la API con OBS y dos pestañas abiertas                                                                                              | Todos se reconectan y muestran datos actuales                                                          | Manual     |
| E-5  | Pausa de escrituras     | Activar la pausa en la API nueva → probar cada operación                                                                                      | Escrituras `503`; lectura, OBS y seguridad funcionan. Igual con la pausa en la base y el rol de la API | CI         |
| E-6  | Vuelta atrás            | Con datos del MVP guardados: pausar en la base y verificar permisos efectivos → API y web de `277d0b2` → volver a la versión nueva → reanudar | Partidas finalizadas, reglas, historial, totales y diseños idénticos                                   | Parcial    |
| E-7  | Concurrencia            | Registros, reordenamientos, finalización y publicación en paralelo                                                                            | Ver [criterios](#del-mvp)                                                                              | CI         |
| E-8  | Dos cuentas             | Propietario y colaborador en dos navegadores                                                                                                  | Permisos, avisos en vivo y nombres de autores correctos                                                | Manual     |
| E-9  | Pantallas               | 1366 × 768, 1920 × 1080 y móvil                                                                                                               | Sin controles inaccesibles                                                                             | Manual     |
| E-10 | API con pooler          | Migrar por conexión **directa** → API a través de un PgBouncer descartable en Docker, en modo transacción                                     | El candado, las transacciones y los tiempos de espera funcionan igual                                  | Manual     |

Cada ejecución manual deja registrados el commit, la fecha y el resultado en el PR de B10.

### Qué no se puede probar en local

Sin staging, estas piezas se ven por primera vez en producción:

| Pieza                                   | Qué reduce el riesgo                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------- |
| Pooler y suspensión de Neon             | E-10, transacciones cortas, tiempos de espera explícitos y el mismo tamaño de pool |
| Buildpack e ingress de Northflank       | No se cambian; `pnpm run heroku-build` se ejecuta en local antes del PR final      |
| Headers y CSP de Netlify                | `netlify.toml` no cambia; el MVP no suma dominios externos                         |
| Login real con el dominio de producción | No se modifica; es lo primero que se comprueba al publicar                         |
| Retención de la publicación en Netlify  | Confirmarla en el panel antes de B10 (T-11)                                        |

Por eso el lanzamiento va por etapas y con la web anterior publicada hasta comprobar la API.

## Criterios de aceptación

### De cada bloque

- Pasan formato, lint, pruebas unitarias, integraciones y auditoría.
- Las reglas de negocio nuevas tienen pruebas. Las carreras tienen integración con PostgreSQL.
- La API rechaza cada operación no permitida, con una prueba por rol.
- La API nueva funciona con la web de `277d0b2` en los recorridos principales.
- Sus detalles T-n quedaron resueltos y justificados en el PR.

### Del MVP

| Tema                | Criterio                                                                                                                                                                                      |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Registro            | Con 5 en el equipo, 10 registros simultáneos dejan 6 en el equipo y 9 en la caja, sin errores                                                                                                 |
| Reordenar           | Intercambiar dos posiciones ocupadas publica una sola versión en OBS                                                                                                                          |
| Anular una muerte   | Vuelve a su posición si está libre; si se ocupó, va a la caja. El historial muestra la anulación                                                                                              |
| Resurrección        | Con lugar en el equipo, el Pokémon va a la caja                                                                                                                                               |
| Reglas              | Una advertencia sin confirmar no guarda nada. Confirmada, guarda el cambio y la excepción                                                                                                     |
| Confirmaciones      | Si entre el aviso y la confirmación otra persona cambia la situación, responde `409` con el aviso nuevo y no guarda nada. Probado en paralelo                                                 |
| Captura             | Cambiar qué formas de obtención consumen modifica solo las advertencias siguientes                                                                                                            |
| Duplicados          | Con una evolución aleatoria cuentan ambas familias. Al anularla, o al corregir una especie mal cargada, la incorrecta deja de contar                                                          |
| Solo lectura        | Una partida finalizada rechaza toda escritura del dominio, pero permite revocar enlaces y quitar colaboradores                                                                                |
| Revocación          | Al quitar a un colaborador mientras escribe, su cambio termina antes o se rechaza. Nunca se guarda después                                                                                    |
| Saturación          | Sin conexiones o con el candado ocupado, responde `503` reintentable y no guarda nada                                                                                                         |
| Anular evolución    | Si el nivel se editó después, se conserva                                                                                                                                                     |
| Equipo y cementerio | Un Pokémon nunca aparece a la vez en los dos en OBS, tampoco si falla una publicación; una excepción a esto requiere aprobación                                                               |
| Historial           | Con 20.000 acontecimientos se puede seguir registrando capturas y muertes, y filtrar y paginar usa el índice, comprobado con `EXPLAIN`. Dos hechos en el mismo milisegundo conservan su orden |
| Autores             | Propietario y colaborador ven el nombre visible. Ninguna respuesta pública lo contiene                                                                                                        |
| Ubicaciones         | Un nombre sin fuente oficial en español se muestra con su idioma. Un texto libre igual a un nombre alternativo cuenta como la misma ubicación                                                 |
| Partidas previas    | E-1: se ven y se editan igual después de migrar, también las completadas y abandonadas                                                                                                        |
| Overlays previos    | Los layouts v1 y v2 existentes se dibujan igual, comparados por captura                                                                                                                       |
| OBS abierto         | E-3                                                                                                                                                                                           |
| Guardar un diseño   | OBS lo muestra sin refrescar la fuente. Renovar el enlace antes de guardar no provoca un conflicto                                                                                            |
| Vuelta atrás        | E-5 y E-6                                                                                                                                                                                     |
| Privacidad          | La respuesta pública contiene solo las claves previstas                                                                                                                                       |
| Editor              | A 1366 × 768 no hay desplazamiento de página ni controles inaccesibles                                                                                                                        |
| Accesibilidad       | Registrar, reordenar, evolucionar y finalizar se completan con teclado                                                                                                                        |
| Landing             | No anuncia nada que no esté disponible                                                                                                                                                        |

### Secuencias de estadísticas

Cada tabla se aplica paso a paso sobre el mismo Pokémon. Son pruebas obligatorias de B2 y B5b.

**Baja anterior al MVP**, en una partida con esa única baja. Los totales se muestran como "N o más"; con cero, "Sin datos anteriores al historial".

| Paso                              | Muertes | Resurrecciones | En cementerio |
| --------------------------------- | ------- | -------------- | ------------- |
| 1. Después de migrar              | 1       | 0              | 1             |
| 2. Revivir                        | 1       | 1              | 0             |
| 3. Morir otra vez                 | 2       | 1              | 1             |
| 4. Revivir otra vez               | 2       | 2              | 0             |
| 5. Anular la última resurrección  | 2       | 1              | 1             |
| 6. Anular la última muerte        | 1       | 1              | 0             |
| 7. Anular la primera resurrección | 1       | 0              | 1             |
| 8. Anular la baja histórica       | 0       | 0              | 0             |

**Pokémon registrado en una partida nueva.** Los totales son exactos.

| Paso                       | Muertes | Resurrecciones | En cementerio |
| -------------------------- | ------- | -------------- | ------------- |
| 1. Registrar               | 0       | 0              | 0             |
| 2. Morir                   | 1       | 0              | 1             |
| 3. Revivir                 | 1       | 1              | 0             |
| 4. Morir otra vez          | 2       | 1              | 1             |
| 5. Anular la última muerte | 1       | 1              | 0             |
| 6. Eliminar el Pokémon     | 0       | 0              | 0             |

Además:

- Eliminar en **cualquier** paso de las dos tablas quita solo lo de ese Pokémon. Los totales de los demás no cambian y queda una corrección con autor y fecha.
- Editar nivel, apodo o ubicación, evolucionar y mover entre equipo y caja nunca cambian las muertes.
- Una baja guardada sin acontecimiento, también después de una resurrección registrada, cuenta como una muerte.
- Una prueba recorre secuencias generadas y compara el total con un modelo simple.

## Pruebas

| Nivel       | Qué cubre                                                                                                                                                                                         |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Unitarias   | Evaluación de reglas y huellas, topes, familias, estadísticas por secuencias, elementos de overlay, catálogos                                                                                     |
| Integración | Migración sobre datos previos, asignación y reordenamiento simultáneos, finalizar contra escribir, confirmaciones con cambios en el medio, historial en la misma transacción, pausa de escrituras |
| Contrato    | Respuestas nuevas validadas con los validadores de la web de `277d0b2`                                                                                                                            |
| Componentes | Modales, confirmación de excepciones, reordenar con botones, navegación por rol                                                                                                                   |
| SSE         | Eventos nuevos, cliente viejo que los ignora, cupos sin cambios                                                                                                                                   |
| Manual      | Los [escenarios locales](#escenarios-locales-reproducibles) marcados como manuales                                                                                                                |

CI aplica las migraciones sobre una base vacía y, en otra, sobre datos del esquema anterior (E-1, `apps/api/tests/mvp-upgrade.ts`).

## Migraciones

Sigue el patrón expandir → desplegar → contraer de [despliegue distribuido](../architecture/deployment-distributed.md#migraciones).

1. **Expandir:** columnas y tablas nuevas de la [arquitectura](../architecture/pokemon-mvp.md#modelo-de-datos). La API actual sigue en servicio sobre ese esquema hasta que se despliega la nueva.
2. **Desplegar:** API y después web.
3. **Contraer, en otra versión:** quitar `status` y `teamSlot` del registro, y los valores derivados de estado y modalidad.

Los bloques pueden agregar migraciones a la rama. Antes del lanzamiento se ensaya la secuencia completa en local (E-1). Después de cada migración se ejecuta `restore-writes.sql`, que fija y comprueba los permisos de `runvista_api`; una tabla nueva se agrega antes a la [matriz](../decisions/0011-pausa-y-recuperacion.md#permisos). Las migraciones usan siempre la conexión directa, nunca el pooler.

## Lanzamiento

El problema a resolver es el orden. Netlify y Northflank despliegan `main` al mismo tiempo, y la web nueva contra la API vieja recibe `400`.

1. **Preparar.** Todos los escenarios aprobados sobre el commit exacto que se va a integrar, rama al día con `main` y los tres checks en verde. Sin PR urgentes abiertos. Permisos efectivos y membresías de `runvista_api` comprobados en Neon: si hereda escritura, la pausa no protege y hay que corregirlo antes. Horario sin transmisiones conocidas.
2. **Respaldar.** Backup lógico y branch `pre-pokemon-mvp` en el proyecto de Neon que ya existe. Es el procedimiento habitual antes de migrar, no un entorno nuevo.
3. **Migrar.** Aplicar en producción con el rol dueño y la conexión directa. Ejecutar `restore-writes.sql` y `verify-normal.sql`: sin eso, la API podría reescribir el historial. La API actual sigue en servicio. Comprobar una partida y un overlay.
4. **Retener la web.** Bloquear la publicación automática en Netlify, de modo que compile pero no publique. Si el plan no lo permite, detener sus builds hasta el paso 7 (T-11).
5. **Integrar** el PR final en `main` con squash. Northflank despliega la API.
6. **Comprobar la API** con la web **anterior** todavía publicada: login, equipo, medallas y un OBS abierto desde antes. Desde el paso 5, volver a la API anterior exige siempre pausar las escrituras.
7. **Publicar la web** desde Netlify y desbloquear la publicación automática.
8. **Comprobar** registro, muerte, evolución, reglas, historial, editor y OBS con una partida de prueba propia.
9. **Observar** durante 48 horas: respuestas 4xx y 5xx, publicaciones abandonadas, reconexiones y consumo de Neon.

### Recuperación

Una migración aditiva **no** hace segura la vuelta a la API anterior: ese código no respeta el modo de solo lectura, no evalúa reglas y no escribe acontecimientos ([detalle](../architecture/pokemon-mvp.md#vuelta-atrás-de-la-api)).

| Falla                                        | Respuesta                                                                                                               |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| La migración falla                           | No se integra nada. La versión actual sigue en servicio                                                                 |
| Problema solo en la web                      | Publicar el deploy anterior en Netlify. La API nueva admite la web anterior                                             |
| La API guarda datos incorrectos              | **Activar la pausa de escrituras** en la API nueva. OBS, lectura y seguridad siguen. Corregir y publicar hacia adelante |
| La API nueva no arranca o no sirve para leer | Procedimiento de vuelta atrás, abajo                                                                                    |
| Datos dañados                                | Pausar. Restaurar en un branch nuevo de Neon, verificar y recién entonces promover. Se pierde lo posterior al respaldo  |

**Volver a la API anterior**

1. Publicar en Netlify la web anterior. La nueva enviaría campos que la API vieja rechaza.
2. Si la API responde, activar `RUN_WRITES_PAUSED` para que la persona vea el motivo.
3. Decidir sobre las publicaciones: suspenderlas (por defecto) o, si los equipos guardados son confiables, `publishing = keep`. El reinicio del paso 2 ya perdió los reintentos: con `keep`, ejecutar `node dist/reconcile-teams.js` después del paso 4.
4. Ejecutar `pause-writes.sql` y después `confirm-pause.sql` con el rol dueño ([comandos](../architecture/deployment-distributed.md#pausa-de-escrituras)). **Sin `PAUSE EFFECTIVE` no se sigue.** Si informa `NOT PAUSED`, detener la API y repetir. Si informa transacciones de otros roles, es **obligatorio** revisarlas antes de volver atrás: el script no las espera y podrían escribir.
5. Desplegar en Northflank el build anterior, con el despliegue automático detenido.
6. Comprobar login, lectura, un OBS abierto y que una escritura falla. Los elementos nuevos no se ven; equipo y medallas sí. Avisar que la edición está pausada: la web anterior muestra un error genérico.

**Volver a la versión corregida**

1. Corregir en una rama `fix/...` desde `main`, con PR y los tres checks.
2. Si la corrección incluye una migración, aplicarla y repetir los scripts de pausa y confirmación.
3. Desplegar la API corregida con `RUN_WRITES_PAUSED=true` y comprobar que no queda ninguna instancia de la anterior.
4. Ejecutar `restore-writes.sql`, que exige declarar que la API anterior está detenida, y después `verify-normal.sql`. PostgreSQL no puede saber qué versión corre: [qué queda a cargo de quien opera](../decisions/0011-pausa-y-recuperacion.md#orden-de-recuperación).
5. Ejecutar `node dist/reconcile-teams.js` para publicar los equipos atrasados. Tiene que responder `Reconciliation complete`; si no, resolver los que informa y repetir.
6. Desplegar con `RUN_WRITES_PAUSED=false` y publicar la web nueva. El reinicio hace que los overlays abiertos se actualicen.

Con las escrituras pausadas no se modifican partidas finalizadas, reglas, acontecimientos ni diseños, así que no hay nada que reconciliar al volver. Las excepciones son las operaciones de seguridad y eliminar una partida, que siguen disponibles.

**No hay vuelta atrás sin pausa**, tampoco si parece no haber datos del MVP ([motivo](../architecture/pokemon-mvp.md#vuelta-atrás-de-la-api)).

**Costo aceptado:** durante una vuelta atrás nadie puede registrar en su partida. Es preferible a perder o falsear historial, y la transmisión sigue mostrando el último equipo.

**En B10** hay que integrar `verify-normal.sql` al procedimiento de migraciones de producción: hoy es un paso manual obligatorio.

**Antes de B10 hay que ensayar la pausa y la vuelta atrás en local** (E-5 y E-6), con OBS abierto, una partida finalizada, reglas activas y diseños con elementos nuevos.

## Lo que hace falta para empezar

Las decisiones están cerradas y la revisión independiente aprobó el diseño para B0. Falta una autorización expresa para:

1. crear `release/pokemon-mvp` y su ruleset;
2. modificar `ci.yml` en esa rama;
3. implementar B0 y B1.

El propietario también tiene que revisar los paneles de Netlify y Northflank antes de subir la rama.
