# MVP Pokémon: plan de implementación y lanzamiento

Fecha: 2026-12-28. **B0, B1 y B7.1 están completados** e integrados en `release/pokemon-mvp`. Sigue B2, en partes con autorización propia: **B2.1**, la [identidad de las altas](../decisions/0012-identidad-de-escrituras.md), está implementada y **en revisión, sin integrar**.

**Aprobado (D-17):** rama de integración, bloques por PR, validación en local y en GitHub Actions, un único PR final hacia `main` y publicación del MVP completo. **No hay staging en la nube** ni se crea infraestructura: ni proyectos de Neon, servicios de Northflank, sitios de Netlify, dominios ni aplicaciones de Twitch.

**Aprobado tras la revisión técnica:** la división en bloques, sus dependencias, la separación de B7 en tres partes, el [orden de ejecución](#orden-de-ejecución) y las [decisiones técnicas](../architecture/pokemon-mvp.md#decisiones-técnicas-aprobadas).

**Propuesto:** los pasos de lanzamiento y recuperación. Se ajustan sin cambiar el alcance.

El comportamiento está en la [especificación](pokemon-mvp.md) y el diseño técnico en la [arquitectura del MVP](../architecture/pokemon-mvp.md).

## Estado

| Bloque | Qué quedó                                              | PR                                                       | Commit    |
| ------ | ------------------------------------------------------ | -------------------------------------------------------- | --------- |
| —      | Especificación, arquitectura y este plan, en `main`    | [40](https://github.com/sebamoccagatta/runvista/pull/40) | `7465b01` |
| B0     | Rama de integración, CI, datos sintéticos y base local | [41](https://github.com/sebamoccagatta/runvista/pull/41) | `fba1f1a` |
| B1.1   | Modelo de datos y E-1                                  | [42](https://github.com/sebamoccagatta/runvista/pull/42) | `941b6d2` |
| B1.2   | Candado, autorización y tiempos de espera              | [43](https://github.com/sebamoccagatta/runvista/pull/43) | `35fd5a7` |
| B1.3   | Historial, solo lectura y T-1                          | [44](https://github.com/sebamoccagatta/runvista/pull/44) | `85032fa` |
| B1.4   | Pausa de escrituras y recuperación                     | [45](https://github.com/sebamoccagatta/runvista/pull/45) | `58c03e3` |
| B7.1   | Estructura visual, navegación, biblioteca y estudio    | [47](https://github.com/sebamoccagatta/runvista/pull/47) | `0da43ec` |

`historyComplete` sigue en `false`. B2 es el candidato para activarlo, solo si se cumple su [condición](../decisions/0010-historial-y-solo-lectura.md).

## Bloques

Cada bloque es uno o varios PR chicos hacia `release/pokemon-mvp`. El tamaño es relativo. Los T-n son [detalles por resolver](../architecture/pokemon-mvp.md#detalles-por-resolver).

| Bloque   | Contenido                                                                                                                                                                                                                        | Depende de         | Tamaño | Decisiones                   | Detalles            |
| -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ------ | ---------------------------- | ------------------- |
| **B0**   | Rama de integración, CI y protección; comprobación de despliegues; datos sintéticos en SQL y guía del entorno local                                                                                                              | —                  | S      | D-17                         | —                   |
| **B1**   | Migración con la secuencia del historial, candado por partida, tiempos de espera, permisos nuevos, historial, colaboración y solo lectura en la función común, pausa de escrituras y sus scripts, `select` explícito en partidas | B0                 | L      | D-01, D-02, D-04, D-11       | T-1, T-2, T-6, T-12 |
| **B2**   | API de Pokémon: asignación automática, reordenar, evolucionar, morir, revivir, anular, eliminar, ubicación y encuentros fallidos                                                                                                 | B1                 | L      | D-10, D-14                   | T-3, T-4, T-8, T-14 |
| **B3**   | Catálogos: ubicaciones con nombres alternativos, tipos, familias y claves de la Liga                                                                                                                                             | B0                 | M      | D-05                         | T-7                 |
| **B4**   | Reglas: seis modalidades, formas que consumen captura, configuración y cálculo del tope de nivel, evaluación, advertencias con huella y excepciones                                                                              | B2, B3, B5a        | L      | D-03, D-06, D-07, D-09, D-15 | T-5, T-15, T-16     |
| **B5a**  | Liga, objetivos, finalizar y reabrir                                                                                                                                                                                             | B1, B3             | M      | D-01, D-11                   | —                   |
| **B5b**  | Consulta de límites de nivel, historial con autores, estadísticas y resumen de partidas (`?include=summary`)                                                                                                                     | B2, B4, B5a        | M      | D-07, D-08                   | —                   |
| **B6**   | Elementos de overlay: formato, datos públicos, eventos SSE, actualización al guardar y renderizado                                                                                                                               | B4, B5b            | L      | D-04, D-13                   | T-9, T-13           |
| **B7.1** | [Estructura visual, navegación y biblioteca](#b71-estructura-visual-navegación-y-biblioteca), con las APIs disponibles al cerrar B1                                                                                              | B1                 | M      | —                            | —                   |
| **B7.2** | [Experiencia de Pokémon](#b72-experiencia-de-pokémon): registro, equipo, caja, cementerio, capturas y correcciones                                                                                                               | B7.1, B2, B3       | L      | —                            | —                   |
| **B7.3** | [Completar biblioteca y estudio](#b73-completar-biblioteca-y-estudio): resumen, estadísticas, estados finales y advertencias                                                                                                     | B7.2, B4, B5a, B5b | M      | —                            | —                   |
| **B8**   | Editor de overlays a pantalla completa, con capacidades reducidas en pantallas pequeñas                                                                                                                                          | B6                 | L      | D-12                         | T-10                |
| **B9**   | Progreso, historial, configuración y reglas en la web                                                                                                                                                                            | B4, B5a, B5b, B7.3 | M      | D-03, D-06, D-08, D-09       | —                   |
| **B10**  | Landing, documentación, ensayo local completo, PR final y lanzamiento                                                                                                                                                            | Todos              | M      | D-17                         | T-11                |

D-16 no aparece porque ampliar las Ligas incompletas quedó pospuesto.

**Dependencias entre B4 y B5.** El tope automático de B4 usa los combates de la Liga ya superados, que aporta B5a. B5b necesita las muertes de B2 y las excepciones y el tope de B4. Por eso B5 va en dos partes: con una sola, B4 y B5 dependerían uno del otro.

**B7 va en tres partes** porque entero dependía de B2 a B5b. B7.1 solo necesita B1, y así las pantallas nuevas se construyen desde el principio sobre la estructura definitiva. B9 dependía de B7 completo y por eso depende de B7.3.

**Caminos más largos:** B0 → B1 → B2 → B4 → B5b y, desde ahí, B6 → B8 o B7.3 → B9, hasta B10. También tienen que llegar a tiempo B0 → B3 → B5a → B4, y B1 → B7.1 → B7.2 → B7.3.

### Orden de ejecución

Aprobado. Es una elección, no una obligación técnica: lo obligatorio es la columna "Depende de".

| Paso | Bloques       | Orden obligatorio dentro del paso o respecto del anterior                             |
| ---- | ------------- | ------------------------------------------------------------------------------------- |
| 1    | B0 y B1       | Completados                                                                           |
| 2    | B7.1          | Completado                                                                            |
| 3    | B2 y B3       | No dependen entre sí. B2.1 en revisión                                                |
| 4    | B7.2          | Necesita B7.1, B2 y B3                                                                |
| 5    | B5a, B4 y B5b | En ese orden: B4 necesita B5a, y B5b necesita B4. Ir después de B7.2 es por elección  |
| 6    | B7.3          | Necesita todo lo anterior                                                             |
| 7    | B6            | Necesita B4 y B5b. Ir después de B7.3 es por elección                                 |
| 8    | B8            | Necesita B6                                                                           |
| 9    | B9            | Necesita B7.3 y, a través de él, B4, B5a y B5b. Ir después de B6 y B8 es por elección |
| 10   | B10           | Necesita todos                                                                        |

**Qué se podría hacer en paralelo** sin romper dependencias, si más adelante conviene: B7.1, B2 y B3; B7.2 con B5a, B4 y B5b; y, al cerrar B5b, overlays (B6 y B8) con web (B7.3 y B9).

## División de B7

| Funcionalidad                           | B7.1                                          | B7.2                                           | B7.3                                                                 | B9                                                |
| --------------------------------------- | --------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------- |
| Estructura, navegación y sistema visual | Todo                                          | —                                              | —                                                                    | —                                                 |
| Biblioteca                              | Propias y compartidas, con los datos actuales | —                                              | Resumen, en curso y finalizadas, "Consultar", ilustración por región | —                                                 |
| Resumen de la partida                   | Datos actuales, editar, eliminar y salir      | —                                              | Resumen real y estadísticas                                          | Acceso del colaborador a las reglas (D-09)        |
| Pokémon                                 | El panel actual, en su propia sección         | Registro, movimientos, capturas y correcciones | Advertencias y confirmación de excepciones                           | —                                                 |
| Progreso                                | Medallas y topes actuales                     | —                                              | —                                                                    | Liga, objetivos y límites personalizados          |
| Historial                               | —                                             | —                                              | —                                                                    | Consulta, filtros, paginación y autores           |
| Configuración                           | El panel actual                               | —                                              | —                                                                    | Modalidades, reglas y formas que consumen captura |
| Colaboradores                           | El panel actual                               | —                                              | —                                                                    | —                                                 |
| Overlays                                | El editor actual; el nuevo es de B8           | —                                              | —                                                                    | —                                                 |
| Finalizar, reabrir y solo lectura       | —                                             | —                                              | Todo                                                                 | Sus pantallas respetan la solo lectura            |

### B7.1: estructura visual, navegación y biblioteca

**Depende de** B1. No necesita cambios en la API.

**Alcance**

- Estructura general de la aplicación y sistema visual, con los componentes compartidos que hagan falta en `packages/ui`.
- Biblioteca de partidas propias y compartidas.
- Navegación contextual y colapsable dentro de la partida, con las [rutas previstas](../architecture/pokemon-mvp.md#frontend).
- Pantallas existentes adaptadas al nuevo contenedor, sin cambiar lo que hacen.
- Diseño responsive y permisos actuales de propietario y colaborador.
- Avisos comprensibles para los errores que la API ya devuelve desde B1: `DATABASE_BUSY`, `WRITE_OUTCOME_UNKNOWN` y `WRITES_PAUSED`.

**Qué permiten las APIs actuales**

| Sección       | Disponible hoy                                                                       | Propietario | Colaborador |
| ------------- | ------------------------------------------------------------------------------------ | ----------- | ----------- |
| Biblioteca    | Título, descripción, estado, rol y fechas; crear una partida                         | Sí          | Sí          |
| Resumen       | Los mismos datos y los cambios en vivo                                               | Sí          | Sí          |
| Resumen       | Editar datos y estado; eliminar la partida                                           | Sí          | No          |
| Resumen       | Salir de la partida                                                                  | No          | Sí          |
| Pokémon       | Listar, registrar, editar y mover; estado de la publicación en OBS y publicar a mano | Sí          | Sí          |
| Progreso      | Medallas y topes por líder; Liga informativa                                         | Sí          | Sí          |
| Configuración | Juego, tipo de desafío y aumento porcentual                                          | Sí          | No          |
| Colaboradores | Lista, invitaciones y quitar acceso                                                  | Sí          | No          |
| Overlays      | Diseños, vista previa y enlace de OBS                                                | Sí          | No          |

La lista de partidas **no** incluye juego, región, equipo, medallas, resultado ni fecha de finalización. La biblioteca no los muestra ni los pide partida por partida.

**Exclusiones**

- Todo lo que necesita B2 a B6: reordenar, evolucionar, anular, ubicaciones, reglas, objetivos, historial, estadísticas y finalizar.
- Secciones vacías o deshabilitadas que anuncien esas funciones. Historial no aparece en el menú hasta B9.
- "Completada" y "Abandonada" se muestran como hoy y siguen editables (D-01). La solo lectura y "Consultar" son de B7.3.
- El editor nuevo de overlays (B8) y la landing (B10).
- Cambios en la API, las migraciones o las páginas públicas de OBS.

**Entregables**

- Contenedor de la partida con rutas hijas, y menú contextual.
- Biblioteca nueva.
- Componentes compartidos, visibles en la galería de desarrollo.
- Pruebas de navegación por rol y de las pantallas adaptadas.
- [Identidad visual](../decisions/0004-identidad-visual.md) actualizada con lo que se decida.

La identidad visual concreta y las decisiones de diseño se trabajan **al comenzar B7.1**. Este plan no las fija.

**Criterios de aceptación**, además de los de [cada bloque](#de-cada-bloque):

- Todo lo que hoy se puede hacer en la biblioteca, la partida y el editor se sigue pudiendo hacer, con las mismas APIs.
- La biblioteca distingue propias y compartidas, y resuelve los estados de carga, vacío, error y sesión no iniciada.
- La gestión de colaboradores conserva todas sus funciones actuales (lista, invitar, cancelar una invitación y quitar acceso), aunque se integre como acción contextual del estudio.
- El propietario ve Resumen, Pokémon, Progreso, Overlays, Configuración y Colaboradores. El colaborador ve solo Resumen, Pokémon y Progreso, y puede salir de la partida.
- Abrir por URL una sección sin permiso no muestra sus datos ni acciones, y ofrece volver. La API sigue decidiendo.
- Cada sección tiene su URL: recargar, volver y compartir el enlace funcionan. Los enlaces guardados a `/app/runs/:id` y a overlays siguen sirviendo, y las anclas viejas llevan al Resumen.
- Hay **una** sola conexión en vivo por partida abierta, también al cambiar de sección.
- `/obs/:token`, `/invite/:token` y la vista previa no cambian su URL ni su comportamiento, y OBS se ve igual.
- A 1366 × 768, 1920 × 1080 y en móvil no hay controles inaccesibles ni desplazamiento horizontal de la página. El editor de overlays conserva su comportamiento actual en pantallas chicas hasta B8.
- La navegación y los diálogos se usan con teclado, con foco visible, y respetan la preferencia de movimiento reducido.
- La estructura puede quedar preparada para funciones futuras, pero ninguna pantalla muestra datos o estadísticas ficticios, controles de funciones que no existen ni secciones vacías anticipadas.
- Con `WRITE_OUTCOME_UNKNOWN` no se invita a repetir la acción: primero se vuelve a consultar el estado y recién entonces se permite repetirla. La web trata igual una escritura cuya respuesta se pierde, no se entiende o viene de un `5xx` que no garantiza nada. Con `WRITES_PAUSED` se explica que no se guardó nada.
- Se conserva la firma Created by Woden.

### B7.2: experiencia de Pokémon

**Depende de** B7.1, B2 y B3.

- Modal único de registro, que asigna el lugar solo, y edición con los mismos campos.
- Equipo, caja y cementerio en una única sección. Reordenar arrastrando o con botones equivalentes.
- Ubicación y forma de obtención, con el catálogo cargado por ruta y texto libre. Vista desplegable de capturas por ubicación.
- Encuentros fallidos: registrar, corregir y eliminar.
- Evolución, muerte, resurrección, correcciones y anulaciones. Eliminar un Pokémon, solo el propietario.

**No incluye** advertencias ni confirmaciones de reglas: dependen de B4 y se incorporan en B7.3. No se simulan reglas que no existen.

**Criterios del MVP que comprueba en la interfaz:** registro, reordenar, anular una muerte, resurrección, anular evolución, ubicaciones y, de accesibilidad, registrar, reordenar y evolucionar con teclado.

### B7.3: completar biblioteca y estudio

**Depende de** B7.2, B4, B5a y B5b.

- Biblioteca con resumen, partidas en curso y finalizadas, **Continuar** o **Consultar**, e ilustración por región.
- Resumen de la partida con datos reales y las [estadísticas](pokemon-mvp.md#estadísticas) disponibles, incluidos "N o más" y "Sin datos anteriores al historial".
- Finalizar con su resultado, reabrir y solo lectura en todas las secciones existentes, también ante un `RUN_FINISHED`.
- Advertencias y confirmación de excepciones en los flujos de Pokémon.

Las interfaces propias de progreso, historial, configuración y reglas son de B9 y no se duplican. Hasta que exista esa pantalla, las advertencias se prueban con reglas cargadas por la API.

**Criterios del MVP que comprueba en la interfaz:** reglas, confirmaciones, captura, duplicados, solo lectura y, de accesibilidad, finalizar con teclado.

## Ramas y CI

```text
main (producción) ◄──────── PR final (squash) ──────── release/pokemon-mvp
   │                                                        ▲         ▲
   └─ fix/... ─► main ─► sync/main-... (merge commit) ──────┘         │
                                                                      │
                              feat/... ─► PR (squash) ────────────────┘
```

### Configuración actual

Consultada en GitHub el 2026-12-27, al cerrar B1:

| Rama                  | Ruleset                       | Merge permitido       |
| --------------------- | ----------------------------- | --------------------- |
| `main`                | `Protect main`                | Solo squash           |
| `release/pokemon-mvp` | `Protect release/pokemon-mvp` | Squash y merge commit |

- Los dos exigen la rama **al día** y los tres checks (`Quality Checks`, `Database Integrations` y `Dependency Audit`), y prohíben borrarla y el push forzado.
- `ci.yml` corre en los PR y pushes hacia las dos ramas.

### Rama de integración

Creada desde `main` y protegida en B0. Antes de subirla se comprobó en los paneles que Netlify publica solo `main`, sin previews de PR, y que Northflank construye solo `main`. Importa porque un preview usaría la API de producción, que toma de `netlify.toml`. Si esa configuración cambia, hay que volver a comprobarlo.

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

El problema a resolver es el orden. Netlify y Northflank despliegan `main` al mismo tiempo, y la web nueva contra la API vieja recibe `400`: desde B2.1 las altas envían `id`, que la API anterior rechaza ([ADR 0012](../decisions/0012-identidad-de-escrituras.md#despliegue)). La web se publica solo con la API nueva ya verificada, nunca confiando en el orden de los despliegues automáticos. Cómo asegurarlo se resuelve en B10.

1. **Preparar.** Todos los escenarios aprobados sobre el commit exacto que se va a integrar, rama al día con `main` y los tres checks en verde. Sin PR urgentes abiertos. Permisos efectivos y membresías de `runvista_api` comprobados en Neon: si hereda escritura, la pausa no protege y hay que corregirlo antes. Horario sin transmisiones conocidas.
2. **Respaldar.** Backup lógico y branch `pre-pokemon-mvp` en el proyecto de Neon que ya existe. Es el procedimiento habitual antes de migrar, no un entorno nuevo.
3. **Migrar.** Aplicar en producción con el rol dueño y la conexión directa. Ejecutar `restore-writes.sql` y `verify-normal.sql`: sin eso, la API podría reescribir el historial. La API actual sigue en servicio. Comprobar una partida y un overlay.
4. **Retener la web.** Bloquear la publicación automática en Netlify, de modo que compile pero no publique. Si el plan no lo permite, detener sus builds hasta el paso 7 (T-11).
5. **Integrar** el PR final en `main` con squash. Northflank despliega la API.
6. **Comprobar la API** con la web **anterior** todavía publicada: login, equipo, medallas y un OBS abierto desde antes. Verificar que la versión en servicio acepta un alta con `id`: sin eso no se pasa al paso 7. Desde el paso 5, volver a la API anterior exige siempre pausar las escrituras.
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

## Autorizaciones

Cada bloque necesita una autorización expresa para empezar, y otra para integrar cada PR.

| Qué                                            | Estado                   |
| ---------------------------------------------- | ------------------------ |
| Rama de integración, su ruleset y `ci.yml`     | Autorizado y hecho en B0 |
| B0 y B1                                        | Autorizados y cerrados   |
| División de B7 y [orden](#orden-de-ejecución)  | Aprobados                |
| B7.1                                           | Autorizado y cerrado     |
| B2.1                                           | Autorizado, sin integrar |
| El resto de B2 y los bloques siguientes        | Pendientes               |
| PR final, producción, Neon y publicación (B10) | Pendientes               |
