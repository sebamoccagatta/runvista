# Auditoría del estado actual de Runvista

## 1. Resumen ejecutivo

Runvista está en producción y su flujo principal funciona: iniciar sesión con Twitch, crear una partida, cargar el equipo, marcar medallas, diseñar un overlay y verlo en OBS con actualización en vivo. También funcionan los colaboradores por invitación.

El código auditado pasa lint, 1262 pruebas unitarias y de componentes, build, validación de Prisma, las 14 migraciones y los 10 scripts de integración contra PostgreSQL.

No se encontró ningún hallazgo crítico. Los más importantes son:

- **Fuga de cupos de conexiones en vivo (H-01, media).** Si un cliente corta mientras la API valida su acceso, su cupo queda ocupado hasta reiniciar el proceso. Reproducido.
- **Script de Netlify dentro de la página de OBS (H-02, media).** Producción inyecta un iframe promocional en `/obs/:token`. No se lo vio pintado en las capturas, pero falta comprobarlo en OBS.
- **Avisos de dependencias (H-03, media).** `pnpm audit` informa 11, cinco de ellos en el árbol de producción. No se demostró que sean explotables.
- **Validación de base fuera de CI (H-04, media).** Ni las integraciones ni las migraciones se ejecutan automáticamente.

El producto es hoy un **gestor de equipo y medallas con overlays**. No aplica reglas de Nuzlocke o Randomlocke, no registra encuentros y la integración con Twitch se limita al inicio de sesión. El README promete más de lo que hay en algunos puntos y describe menos en otros.

## 2. Fecha, rama y commit auditados

| Dato             | Valor                                                                                     |
| ---------------- | ----------------------------------------------------------------------------------------- |
| Fecha            | 2026-12-25 (UTC-3)                                                                        |
| Rama             | `feat/levelcap-liga`                                                                      |
| Commit           | `27acefd65f1f9ee59a3c8c32789f78e9317913e0`                                                |
| `origin/main`    | `1b3d958842ea997889aff8dded640dd861ff3095` (squash del PR 35)                             |
| Diferencia       | Un commit de cada lado, pero el mismo árbol (`319deaad…`): **el contenido es idéntico**   |
| Cambios locales  | Ninguno al empezar; sin stash                                                             |
| `main` local     | `3e365fd`, un commit detrás de `origin/main`                                              |
| PR e issues      | PR 1 a 35 mergeados; ninguno abierto. Sin issues abiertos                                 |
| Ramas pendientes | 34 ramas remotas no figuran como mergeadas por ancestría, algo esperable con squash merge |

Ramas con contenido que conviene revisar antes de borrar: `doc/update-readme` (`bbf9b13`, actualización del README sin PR), y las locales `chore/production-deployment` (`3db88b5`) y `docs/team-overlay-design` (`c2c3006`). No se comparó su contenido línea por línea con `main`.

## 3. Alcance y limitaciones

**Qué se hizo:** lectura de código, esquema, migraciones y documentación; ejecución de los controles de calidad; integraciones y experimentos sobre un PostgreSQL 17 descartable en Docker; revisión de la web en navegador a 375 px y en escritorio con datos de prueba; consultas `GET` de solo lectura a producción y a GitHub.

**Qué no se hizo:**

- No se escribió en producción ni se hicieron ataques o pruebas de carga contra ella.
- No se leyeron archivos `.env` ni `.env.example`: los permisos del entorno lo impiden.
- No se accedió a los paneles de Netlify, Northflank, Neon ni Twitch.
- No se completó un inicio de sesión real con Twitch.
- No se probó dentro de OBS Studio, solo la página que OBS carga.

**Estados usados en el inventario:** _implementada_ (comportamiento comprobado en código y pruebas), _parcial_, _pendiente_ y _no verificada_.

## 4. Arquitectura actual

Monorepo pnpm con 396 archivos versionados.

| Unidad                                                                                         | Estado         | Función                                                          |
| ---------------------------------------------------------------------------------------------- | -------------- | ---------------------------------------------------------------- |
| `apps/api`                                                                                     | Activa         | Fastify 5, Zod 4, Prisma 7 y PostgreSQL                          |
| `apps/web`                                                                                     | Activa         | React 19, Vite 8, Tailwind 4. Incluye el editor y la vista OBS   |
| `packages/pokemon`                                                                             | Activo         | Juegos, especies, variedades, medallas, liga, objetos, Poké Ball |
| `packages/overlay-engine`                                                                      | Activo         | Formato del layout, estilos, ajuste de texto, cambios de equipo  |
| `packages/ui`                                                                                  | Activo         | Componentes visuales                                             |
| `apps/overlay`, `apps/twitch-worker`, `packages/config`, `contracts`, `domain`, `pokemon-data` | **Reservados** | Solo contienen `.gitkeep`                                        |

**Separación de responsabilidades.** La API usa módulos con rutas, esquemas y servicio. La autorización de partidas está centralizada en `run-access.ts`. `app.ts` recibe dependencias opcionales, lo que permite probar sin base de datos.

**Dependencias entre módulos.** `apps/api` y `apps/web` consumen los paquetes compartidos desde `dist`, así que hay que compilarlos antes de probar. No existe un paquete de contratos: los tipos de respuesta se declaran aparte en API y web, y pueden divergir sin que lo detecte TypeScript.

**Tiempo real.** `OverlayEventBus` es un bus en memoria con dos canales SSE: uno público por enlace OBS y otro para miembros de la partida. Los eventos solo avisan que algo cambió; el cliente vuelve a pedir los datos.

**Concurrencia:**

- La publicación del equipo usa transacciones `Serializable` con tres intentos ante conflicto.
- El resto usa el aislamiento por defecto. Las cuotas se cuentan y después se inserta, por lo que admiten carreras (H-08).
- La posición del equipo está protegida por una restricción única en la base.

**Límites de escalabilidad:**

- El bus, el rate limiting, los cupos SSE y los `state` consumidos viven en memoria. **La API solo puede correr en una instancia.**
- El pool de PostgreSQL admite 5 conexiones por proceso.
- Hay un máximo de 500 conexiones SSE por tipo de canal.
- La web se entrega en un único bundle de 582 kB (162 kB con gzip), sin división por rutas. La página de OBS también lo descarga.

## 5. Inventario funcional completo

### 5.1 Autenticación y usuarios

| Aspecto            | Detalle                                                                                                               |
| ------------------ | --------------------------------------------------------------------------------------------------------------------- |
| **Estado**         | Implementada. El recorrido real con Twitch no fue verificado                                                          |
| **Comportamiento** | Login OAuth con Twitch sin scopes. Crea o actualiza el usuario y abre una sesión de 7 días en cookie                  |
| **Evidencia**      | `modules/auth/twitch.routes.ts`, `auth.session-service.ts`, `auth.session-routes.ts`; `AuthControls.tsx`              |
| **Persistencia**   | `User`, `Session` (hash SHA-256). No guarda tokens de Twitch                                                          |
| **Endpoints**      | `GET /api/auth/twitch/login`, `GET /api/auth/twitch/callback`, `GET /api/auth/me`, `POST /api/auth/logout`            |
| **Permisos**       | Públicos; `me` responde 401 sin sesión                                                                                |
| **Pruebas**        | Amplias en `modules/auth/*.test.ts` e integración de sesión                                                           |
| **Limitaciones**   | Vencimiento fijo; sin "cerrar todas las sesiones"; las sesiones vencidas no se purgan; no se puede eliminar la cuenta |

### 5.2 Gestión de partidas

| Aspecto            | Detalle                                                                                                                              |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| **Estado**         | Implementada                                                                                                                         |
| **Comportamiento** | Crear, listar, ver, editar y borrar. Estados: borrador, activa, pausada, completada y abandonada, con cualquier transición permitida |
| **Evidencia**      | `run.routes.ts`, `run.service.ts`, `run.schemas.ts`; `DashboardPage.tsx`, `RunDetailsPage.tsx`                                       |
| **Persistencia**   | `Run`, `RunParticipant`                                                                                                              |
| **Endpoints**      | `POST` y `GET /api/runs`; `GET`, `PATCH` y `DELETE /api/runs/:id`                                                                    |
| **Permisos**       | Ver: miembros. Editar y borrar: propietario                                                                                          |
| **Pruebas**        | Rutas, esquemas, servicio, acceso, dashboard y `run.integration.ts`                                                                  |
| **Limitaciones**   | El estado es una etiqueta y no restringe la edición. El listado devuelve 50 partidas como máximo. Cuota de 25 partidas propias       |

### 5.3 Tipos de reto y reglas

| Aspecto            | Detalle                                                                                                                      |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| **Estado**         | **Parcial**                                                                                                                  |
| **Comportamiento** | Se elige Normal, Nuzlocke, Randomlocke o Personalizado y se guarda. **Ninguna regla se aplica**                              |
| **Evidencia**      | Enum `ChallengeType`; `run-configuration.service.ts`; `RunConfigurationPanel.tsx`                                            |
| **Persistencia**   | `RunConfiguration.challengeType`                                                                                             |
| **Endpoints**      | `GET` y `PUT /api/runs/:id/configuration`                                                                                    |
| **Permisos**       | Solo propietario                                                                                                             |
| **Pruebas**        | Cubren el guardado, no las reglas, porque no existen                                                                         |
| **Limitaciones**   | En una partida Nuzlocke, un Pokémon caído puede volver al equipo (reproducido). No hay encuentros por zona ni reglas propias |

### 5.4 Configuración del juego

| Aspecto            | Detalle                                                                                                                            |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------- |
| **Estado**         | Implementada                                                                                                                       |
| **Comportamiento** | Elige uno de 38 juegos y un aumento de nivel de los rivales de 0 a 100 %                                                           |
| **Evidencia**      | `run-configuration.schemas.ts`; `packages/pokemon/src/games.ts`                                                                    |
| **Persistencia**   | `RunConfiguration`                                                                                                                 |
| **Endpoints**      | Los de 5.3                                                                                                                         |
| **Permisos**       | Solo propietario                                                                                                                   |
| **Pruebas**        | Esquemas, rutas, servicio, panel y `games.test.ts`                                                                                 |
| **Limitaciones**   | Cambiar de juego oculta las medallas anteriores sin borrarlas; reaparecen al volver a un juego que comparta la clave (reproducido) |

### 5.5 Catálogo Pokémon

| Aspecto            | Detalle                                                                                                                                                                           |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado**         | Implementada                                                                                                                                                                      |
| **Comportamiento** | Buscador de especies, variedades, 428 objetos y Poké Balls. Datos generados y versionados en el repositorio                                                                       |
| **Evidencia**      | `species-data.ts`, `varieties-data.ts`, `held-items-data.ts`, `pokeballs.ts`                                                                                                      |
| **Persistencia**   | Ninguna; la base guarda claves e identificadores                                                                                                                                  |
| **Endpoints**      | Ninguno propio                                                                                                                                                                    |
| **Permisos**       | No aplica                                                                                                                                                                         |
| **Pruebas**        | Una suite por catálogo en `packages/pokemon`                                                                                                                                      |
| **Limitaciones**   | No se filtran especies por juego. Los sprites se cargan desde `raw.githubusercontent.com`. Quitar una clave de objeto o Poké Ball deja inválidos los equipos ya publicados (H-07) |

### 5.6 Equipo, caja y cementerio

| Aspecto            | Detalle                                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Estado**         | Implementada, **sin eliminación**                                                                                                                                              |
| **Comportamiento** | Alta, edición y movimiento entre equipo (posiciones 1 a 6), caja y bajas                                                                                                       |
| **Evidencia**      | `run-pokemon.routes.ts`, `run-pokemon.service.ts`; `RunPokemonPanel.tsx`                                                                                                       |
| **Persistencia**   | `RunPokemon`, con unicidad de partida y posición                                                                                                                               |
| **Endpoints**      | `GET` y `POST /api/runs/:runId/pokemon`; `PATCH …/:pokemonId`; `PATCH …/:pokemonId/move`                                                                                       |
| **Permisos**       | Propietario y colaborador                                                                                                                                                      |
| **Pruebas**        | Rutas, servicio, operaciones, concurrencia, esquemas, componentes e integración                                                                                                |
| **Limitaciones**   | No se puede borrar un Pokémon cargado por error, ni intercambiar dos posiciones: la ocupada responde 409. No guarda fecha, causa ni lugar de la baja. Cuota de 500 por partida |

### 5.7 Capturas, evoluciones, formas y objetos

| Función           | Estado        | Detalle                                                                                                                                                    |
| ----------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Capturas          | **Pendiente** | Solo existe un aviso "Próximamente" visible para el propietario (`RunDetailsPage.tsx:35` y `:456`). Se registra la Poké Ball, pero no zona, orden ni fecha |
| Evoluciones       | Implementada  | Se cambia la especie al editar. No guarda el historial ni valida que la evolución exista                                                                   |
| Formas            | Implementada  | `pokemonId` validado contra la especie. Al cambiar de especie, la forma se limpia                                                                          |
| Shiny y Poké Ball | Implementada  | `isShiny` y `pokeBall`                                                                                                                                     |
| Objetos equipados | Implementada  | `heldItem`, visible en el overlay si se activa. Decisión en el ADR 0008                                                                                    |

Comparten persistencia (`RunPokemon`), endpoints y permisos con 5.6. Las pruebas están en `run-pokemon.varieties*.test.ts`, `run-pokemon.held-item.schemas.test.ts`, `EditPokemonForm.test.tsx`, `HeldItemSelect.test.tsx` y `PokeBallSelect.test.tsx`.

### 5.8 Medallas, líderes, topes de nivel y Liga Pokémon

| Aspecto            | Detalle                                                                                                                                                                                                                     |
| ------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado**         | Medallas, líderes y topes: implementada. Liga: **parcial**, solo informativa                                                                                                                                                |
| **Comportamiento** | Marca medallas, muestra el tope del siguiente líder con el aumento configurado y avisa si el equipo lo supera. Lista los miembros de la Liga con sus topes                                                                  |
| **Evidencia**      | `packages/pokemon/src/badges.ts` (`getGameLeague`, línea 643); `run-badge.service.ts`; `RunBadgesPanel.tsx`; `team-level.ts`                                                                                                |
| **Persistencia**   | `RunBadge`. Las victorias de Liga **no se guardan**                                                                                                                                                                         |
| **Endpoints**      | `GET /api/runs/:id/badges`; `PUT /api/runs/:id/badges/:key`                                                                                                                                                                 |
| **Permisos**       | Propietario y colaborador                                                                                                                                                                                                   |
| **Pruebas**        | Catálogo, rutas, panel, nivel del equipo e integración                                                                                                                                                                      |
| **Limitaciones**   | El tope es un aviso, no un bloqueo. Sin medallas para Sol, Luna, Ultrasol, Ultraluna, Leyendas: Arceus y Leyendas: Z-A. La Liga de Galar solo incluye a Leon; Oro, Plata, Cristal y sus remakes solo tienen la primera Liga |

La exactitud de cada nivel no se contrastó con una fuente externa.

### 5.9 Editor visual de overlays

| Aspecto            | Detalle                                                                                                                                                                                                                                                                                                                          |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado**         | Implementada                                                                                                                                                                                                                                                                                                                     |
| **Comportamiento** | Varios diseños por partida. Mueve y redimensiona seis espacios y el bloque de medallas; ajusta visibilidad y estilos, comunes o por espacio; ofrece vista previa                                                                                                                                                                 |
| **Evidencia**      | `RunOverlayEditorPage.tsx`, `OverlayCanvas.tsx`, `OverlayStyleControls.tsx`, `packages/overlay-engine/src/layout.ts`                                                                                                                                                                                                             |
| **Persistencia**   | `RunOverlay.layout` (JSON versionado; los v1 se convierten a v2 al leer)                                                                                                                                                                                                                                                         |
| **Endpoints**      | CRUD en `/api/runs/:runId/overlays`                                                                                                                                                                                                                                                                                              |
| **Permisos**       | Solo propietario                                                                                                                                                                                                                                                                                                                 |
| **Pruebas**        | Layout, estilos, canvas, controles, rutas, borrado e integración                                                                                                                                                                                                                                                                 |
| **Limitaciones**   | Máximo 10 por partida. Guardar **no** avisa a OBS: hay que refrescar la fuente. `animations.enabled` existe en el formato, pero no tiene control en la interfaz. Los cambios sin guardar se confirman al cambiar de diseño, pero no al cerrar o recargar la pestaña. No hay plantillas, texto libre, imágenes ni otros elementos |

### 5.10 Render en OBS y sincronización

| Aspecto            | Detalle                                                                                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado**         | Implementada en navegador. OBS Studio: no verificada                                                                                                          |
| **Comportamiento** | Un enlace secreto muestra el último equipo publicado y las medallas. El equipo se publica solo cuando cambia algo visible. Las entradas y salidas se animan   |
| **Evidencia**      | `PublicObsOverlayPage.tsx`, `obs-overlay.routes.ts`, `overlay-stream.ts`, `team-auto-publisher.ts`                                                            |
| **Persistencia**   | `RunPublishedTeam` (copia del equipo y versión); `RunOverlay.obsPublicId`                                                                                     |
| **Endpoints**      | `GET /api/obs/overlays/:token` y `/events`; `GET`, `POST` y `DELETE …/obs-access`; `GET …/pokemon/publication`; `POST …/pokemon/publish`                      |
| **Permisos**       | Lectura con el token. Gestión del enlace: propietario. Publicación: propietario y colaborador                                                                 |
| **Pruebas**        | Rutas, SSE con conexiones reales, renderer, publicación automática e integraciones                                                                            |
| **Limitaciones**   | Un 404 se trata como revocación y no se reintenta hasta recargar. La web no usa los endpoints de publicación manual, que se conservan por decisión (ADR 0002) |

Si se corta el canal en vivo, el cliente vuelve a pedir los datos y a conectarse cada 10 s. Eso funciona como respaldo y mantiene el overlay actualizado aunque con demora.

### 5.11 Colaboradores, roles e invitaciones

| Aspecto            | Detalle                                                                                                                                                                        |
| ------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Estado**         | Implementada                                                                                                                                                                   |
| **Comportamiento** | El propietario crea enlaces de un solo uso que vencen a los 7 días. Los colaboradores gestionan Pokémon y medallas y pueden salir de la partida                                |
| **Evidencia**      | `run-collaborator.routes.ts`, `run-collaborator.service.ts`, `run-access.ts`; `CollaboratorsPanel.tsx`, `AcceptInvitationPage.tsx`                                             |
| **Persistencia**   | `RunInvitation` (token en hash), `RunParticipant`                                                                                                                              |
| **Endpoints**      | Siete, ver sección 7                                                                                                                                                           |
| **Permisos**       | Gestión: propietario. Salir: colaborador. Aceptar: cualquier sesión con el enlace                                                                                              |
| **Pruebas**        | Token, rutas, panel, aceptación e integraciones de acceso e invitaciones                                                                                                       |
| **Limitaciones**   | Tope de 10 colaboradores, superable por concurrencia (H-08). `VIEWER` existe en el enum pero no otorga nada. Al salir por voluntad propia no se cierra el canal en vivo (H-05) |

### 5.12 Integración con Twitch

| Aspecto            | Detalle                                                      |
| ------------------ | ------------------------------------------------------------ |
| **Estado**         | Inicio de sesión: implementada. Todo lo demás: **pendiente** |
| **Comportamiento** | Usa Twitch solo como proveedor de identidad                  |
| **Evidencia**      | `modules/auth/twitch.*`. `apps/twitch-worker` está vacío     |
| **Persistencia**   | `User.twitchId` y nombre visible                             |
| **Endpoints**      | Los dos de OAuth                                             |
| **Permisos**       | Sin scopes solicitados                                       |
| **Pruebas**        | Cubren OAuth con respuestas simuladas                        |
| **Limitaciones**   | No hay chat, comandos, puntos del canal, EventSub ni alertas |

### 5.13 Sincronización entre miembros

| Aspecto            | Detalle                                                                                                                                               |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado**         | Implementada, con H-01 y H-05 abiertos                                                                                                                |
| **Comportamiento** | Los cambios de Pokémon, medallas y configuración refrescan los paneles de los demás miembros                                                          |
| **Evidencia**      | `run-events.routes.ts`, `overlay-events.ts`, `use-run-live-updates.ts`                                                                                |
| **Persistencia**   | Ninguna; los eventos no se guardan                                                                                                                    |
| **Endpoints**      | `GET /api/runs/:runId/events`                                                                                                                         |
| **Permisos**       | Miembros                                                                                                                                              |
| **Pruebas**        | `run-events.sse.test.ts`, `use-run-live-updates.test.tsx`                                                                                             |
| **Limitaciones**   | Tras 8 reconexiones fallidas deja de intentar sin avisar. No cubre título, estado, colaboradores ni overlays. En ediciones simultáneas gana la última |

### 5.14 Interfaz móvil y accesibilidad

| Aspecto            | Detalle                                                                                                                                                                                                                                              |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Estado**         | **Parcial**: base correcta, sin auditoría completa                                                                                                                                                                                                   |
| **Comportamiento** | A 375 px, el detalle de partida y el editor no desbordan horizontalmente. En el detalle, todos los controles visibles tienen nombre y las imágenes, `alt`. Hay enlace de salto y soporte de `prefers-reduced-motion`                                 |
| **Evidencia**      | Navegador local; `SiteLayout.tsx`, `index.css`                                                                                                                                                                                                       |
| **Pruebas**        | Las de Testing Library consultan roles; no hay pruebas automáticas de accesibilidad ni de navegador                                                                                                                                                  |
| **Limitaciones**   | En el editor, la comprobación simple encontró un control sin nombre detectable, sin confirmar cuál. En el detalle hay un `h4` sin texto visible y dos controles de menos de 24 px. No se evaluaron contraste, lector de pantalla ni teclado completo |

No tiene persistencia, endpoints ni permisos propios.

### 5.15 Funciones incompletas, placeholders y código sin uso

| Elemento                 | Situación                                  |
| ------------------------ | ------------------------------------------ |
| Sección "Capturas"       | Placeholder                                |
| Rol `VIEWER`             | En el esquema, sin efecto                  |
| Publicación manual       | API activa y probada, sin uso desde la web |
| `animations.enabled`     | En el formato, sin control visible         |
| `obsTokenHash`           | Compatibilidad con enlaces antiguos        |
| Seis carpetas reservadas | Vacías                                     |
| `/dev/components`        | Galería disponible solo en desarrollo      |
| Pie de página            | Muestra "En desarrollo" en producción      |

## 6. Modelo de datos

Diez modelos en `apps/api/prisma/schema.prisma`:

| Modelo             | Contenido                      | Restricciones destacadas                                                |
| ------------------ | ------------------------------ | ----------------------------------------------------------------------- |
| `User`             | Identidad                      | `twitchId` único                                                        |
| `Session`          | Hash y vencimiento             | Hash único; se borra con el usuario                                     |
| `Run`              | Partida                        | `owner` con `Restrict`: no se borra un usuario que tenga partidas       |
| `RunConfiguration` | Juego, reto y aumento de nivel | Una por partida                                                         |
| `RunPokemon`       | Pokémon y ubicación            | Única `(runId, teamSlot)`; `CHECK` de especie, nivel, posición y estado |
| `RunBadge`         | Medalla obtenida               | Única `(runId, badgeKey)`                                               |
| `RunParticipant`   | Miembros                       | Única `(runId, userId)`                                                 |
| `RunInvitation`    | Invitaciones                   | Hash único; quien la usó pasa a nulo si se borra                        |
| `RunOverlay`       | Diseño y credencial OBS        | Única `(runId, name)`; credenciales únicas                              |
| `RunPublishedTeam` | Copia pública del equipo       | Una por partida                                                         |

**Integridad.** Los hijos de una partida se eliminan en cascada. `levelCapIncrease` solo se valida en la API, no con un `CHECK`. Las claves de juego, medalla, objeto y Poké Ball son texto validado por la aplicación, no claves foráneas.

**Migraciones.** Las 14 se aplican desde cero y no hay diferencias entre el esquema y la base resultante.

**Compatibilidad.** Los layouts v1 se actualizan al leer. La copia pública, en cambio, se valida estrictamente contra el catálogo vigente (H-07).

**Historial.** No hay tabla de eventos: evoluciones, movimientos, bajas y medallas desmarcadas no dejan registro. Es una función no implementada, no un error.

El comentario del esquema en `RunPublishedTeam` dice que la copia "solo cambia con una publicación explícita". Quedó desactualizado con el ADR 0002.

## 7. Inventario de endpoints y permisos

Hay 38 rutas. **P**: propietario. **C**: colaborador. Toda escritura exige además un `Origin` permitido.

| Método y ruta                                            | Acceso               |
| -------------------------------------------------------- | -------------------- |
| `GET /api/health`                                        | Público              |
| `GET /api/auth/twitch/login`                             | Público              |
| `GET /api/auth/twitch/callback`                          | Público, con `state` |
| `GET /api/auth/me`                                       | Sesión               |
| `POST /api/auth/logout`                                  | Público, idempotente |
| `GET /api/runs`                                          | Sesión               |
| `POST /api/runs`                                         | Sesión               |
| `GET /api/runs/:id`                                      | P, C                 |
| `PATCH /api/runs/:id`                                    | P                    |
| `DELETE /api/runs/:id`                                   | P                    |
| `GET /api/runs/:runId/events`                            | P, C                 |
| `GET /api/runs/:id/configuration`                        | P                    |
| `PUT /api/runs/:id/configuration`                        | P                    |
| `GET /api/runs/:id/badges`                               | P, C                 |
| `PUT /api/runs/:id/badges/:key`                          | P, C                 |
| `GET /api/runs/:runId/pokemon`                           | P, C                 |
| `POST /api/runs/:runId/pokemon`                          | P, C                 |
| `PATCH /api/runs/:runId/pokemon/:pokemonId`              | P, C                 |
| `PATCH /api/runs/:runId/pokemon/:pokemonId/move`         | P, C                 |
| `GET /api/runs/:runId/pokemon/publication`               | P, C                 |
| `POST /api/runs/:runId/pokemon/publish`                  | P, C                 |
| `GET /api/runs/:runId/overlays`                          | P                    |
| `POST /api/runs/:runId/overlays`                         | P                    |
| `GET /api/runs/:runId/overlays/:overlayId`               | P                    |
| `PATCH /api/runs/:runId/overlays/:overlayId`             | P                    |
| `DELETE /api/runs/:runId/overlays/:overlayId`            | P                    |
| `GET /api/runs/:runId/overlays/:overlayId/obs-access`    | P                    |
| `POST /api/runs/:runId/overlays/:overlayId/obs-access`   | P                    |
| `DELETE /api/runs/:runId/overlays/:overlayId/obs-access` | P                    |
| `GET /api/obs/overlays/:token`                           | Token OBS            |
| `GET /api/obs/overlays/:token/events`                    | Token OBS            |
| `GET /api/runs/:runId/collaborators`                     | P                    |
| `DELETE /api/runs/:runId/collaborators/:userId`          | P                    |
| `POST /api/runs/:runId/invitations`                      | P                    |
| `DELETE /api/runs/:runId/invitations/:invitationId`      | P                    |
| `POST /api/runs/:runId/leave`                            | C                    |
| `GET /api/invitations/:token`                            | Sesión y token       |
| `POST /api/invitations/:token/accept`                    | Sesión y token       |

No existe `DELETE` para un Pokémon.

## 8. Estado de las pruebas

| Comando o control              | Resultado                                                                          |
| ------------------------------ | ---------------------------------------------------------------------------------- |
| `pnpm format:check`            | **Falla en esta copia local**; ver H-13. El contenido commiteado cumple el formato |
| `pnpm lint`                    | Pasa                                                                               |
| `pnpm test`                    | Pasa: **139 archivos, 1262 pruebas**                                               |
| `pnpm build`                   | Pasa, con aviso por bundle mayor a 500 kB                                          |
| `pnpm db:validate`             | Esquema válido                                                                     |
| `pnpm db:deploy` y `db:status` | 14 migraciones aplicadas; base al día                                              |
| `prisma migrate diff`          | Sin diferencias                                                                    |
| Integraciones con PostgreSQL   | **10 de 10 pasan**                                                                 |
| `pnpm audit`                   | 11 avisos: 3 críticos, 4 altos, 3 moderados y 1 bajo                               |
| `pnpm audit --prod`            | 5 avisos                                                                           |
| CI de `main`                   | Últimas 6 ejecuciones correctas, incluida la de `1b3d958`                          |

**Integraciones ejecutadas:** `smoke-test`, `run.integration`, `auth.session.integration`, `overlay-persistence`, `pokemon-publication-persistence`, `run-badges-persistence`, `run-collaborators-access`, `run-invitations`, `run-pokemon-db.integration` y `team-auto-publication`.

`auth.session.integration` exige por código el puerto 5434 y la base `runvista_adm`. Para no tocar la base de desarrollo se ejecutó una copia temporal, fuera del repositorio, con ese control adaptado.

**Casos importantes sin prueba:**

- Desconexión de un cliente SSE durante la validación (H-01).
- Cierre del canal en vivo al salir de una partida (H-05).
- Carreras sobre las cuotas y el tope de colaboradores (H-08).
- Publicación cuyo objeto o Poké Ball ya no existe en el catálogo (H-07).
- Agotamiento de los reintentos de publicación automática.
- Recorrido completo en navegador. **No hay suite end-to-end**, aunque la nota del proyecto en Obsidian la marca como hecha.
- `HomePage`, `SiteLayout`, `NotFoundPage`, `RunOverlayPreviewPage` y `OverlayAccessActions` no tienen archivo de prueba propio.

**No ejecutado:** pruebas de carga, OBS Studio, login real con Twitch, restauración de copias de seguridad, auditoría automática de accesibilidad y medición porcentual de cobertura.

## 9. Seguridad

`SECURITY_AUDIT.md` corresponde al commit `db01145` del 2026-11-30, con notas hasta el 2026-12-02. No cubre lo agregado después, como los objetos equipados.

| Hallazgo previo                  | Estado en el commit actual                                                        |
| -------------------------------- | --------------------------------------------------------------------------------- |
| RV-SEC-01 Cupos SSE              | Corregido en su planteo original. **Defecto nuevo en el mismo mecanismo** (H-01)  |
| RV-SEC-02 `state` de OAuth       | Corregido                                                                         |
| RV-SEC-03 Rate limiting y cuotas | Corregido; las cuotas admiten carreras (H-08)                                     |
| RV-SEC-04 `Origin`               | Corregido. La tabla aún dice "pendiente de merge"                                 |
| RV-SEC-05 Errores 5xx            | Corregido                                                                         |
| RV-SEC-06 Headers                | Corregido en la API y en la SPA mediante `netlify.toml`; comprobado en producción |
| RV-SEC-07 Contraseña de ejemplo  | Cerrado por declaración del responsable; no verificable en esta auditoría         |
| RV-SEC-08 Estado en memoria      | Abierto, limitación conocida                                                      |
| RV-SEC-09 Dependencias           | Abierto y con más avisos (H-03)                                                   |
| RV-SEC-10 Cadena de suministro   | Abierto: acciones por tag, sin CodeQL                                             |
| RV-SEC-11 Tokens OBS en claro    | Abierto; permite volver a copiar el enlace                                        |
| RV-SEC-12 Sesiones               | Abierto: sin purga ni cierre global                                               |
| RV-SEC-13 Privacidad             | Abierto: sin borrado de cuenta, sprites de terceros                               |
| RV-SEC-14 Infraestructura        | Parcial: definida en el repositorio, paneles sin verificar                        |

**Revisión por área:**

- **Autorización.** Las consultas filtran por propietario o participación. No se encontró acceso cruzado entre partidas.
- **CSRF y CORS.** `SameSite=Lax`, `Origin` obligatorio en toda escritura y lista exacta de orígenes.
- **Validación.** Zod en parámetros y cuerpos, y límite de 1 MB por solicitud.
- **Exposición de datos.** La respuesta pública de OBS no incluye identificadores internos ni datos del dueño. Los tokens se ocultan en los logs de rutas.
- **CSP.** Activa. El script que inyecta Netlify genera errores de CSP en consola (H-02).

## 10. Estado de infraestructura y despliegue verificable

| Componente        | Comprobado                                                                                                | Sin comprobar                                   |
| ----------------- | --------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| SPA en Netlify    | Responde 200, redirige HTTP a HTTPS, envía CSP, HSTS, `nosniff`, `Referrer-Policy` y `Permissions-Policy` | Configuración del panel y plan                  |
| API en Northflank | `/api/health` responde 200 con headers; `/api/auth/me` responde 401 sin sesión                            | Cantidad de instancias, `TRUST_PROXY`, alertas  |
| Versión           | GitHub registra un despliegue de la API para `1b3d958`                                                    | Que la SPA publicada sea exactamente ese commit |
| Base en Neon      | Nada de forma directa                                                                                     | Migraciones aplicadas, backups, privilegios     |

`/api/health` no consulta la base: puede responder bien aunque PostgreSQL esté caído.

El repositorio conserva una alternativa completa con Docker Compose y Caddy, que incluye copias de seguridad y restauración. En el despliegue distribuido, tanto las migraciones como los backups son manuales según `deployment-distributed.md`.

## 11. Hallazgos con evidencia y severidad

**Severidad:** _alta_, afecta datos, acceso o la función principal sin alternativa; _media_, falla real o riesgo relevante con alcance acotado; _baja_, impacto menor; _informativa_, no es un defecto.

### Errores y riesgos

| ID   | Severidad | Tipo                 | Hallazgo                                                       |
| ---- | --------- | -------------------- | -------------------------------------------------------------- |
| H-01 | Media     | Error reproducido    | Los cupos SSE no se liberan si el cliente corta temprano       |
| H-02 | Media     | Riesgo por confirmar | Netlify inyecta un iframe promocional en la página de OBS      |
| H-03 | Media     | Riesgo               | Avisos de seguridad en dependencias                            |
| H-04 | Media     | Brecha de proceso    | Integraciones y migraciones fuera de CI                        |
| H-05 | Baja      | Error reproducido    | Salir de una partida no cierra el canal en vivo                |
| H-06 | Baja      | Riesgo               | Una publicación automática fallida no se reintenta después     |
| H-07 | Baja      | Riesgo latente       | Quitar claves del catálogo deja el overlay en blanco           |
| H-08 | Baja      | Error reproducido    | Cuotas y tope de colaboradores superables por concurrencia     |
| H-09 | Baja      | Error reproducido    | Partidas inaccesibles desde el dashboard a partir de la 51     |
| H-10 | Baja      | Riesgo operativo     | Dos scripts de integración no comprueban que la base sea local |
| H-11 | Baja      | Limitación           | El canal de miembros deja de reconectar sin avisar             |
| H-12 | Baja      | Documentación        | README y documentos desactualizados                            |
| H-13 | Baja      | Entorno              | `format:check` falla en Windows por finales de línea           |

**H-01. Fuga de cupos SSE.** En `obs-overlay.routes.ts:219` y `run-events.routes.ts:84`, la liberación se registra en el evento `close` después de esperar a la base. Si el cliente ya se había ido, el evento no vuelve a ocurrir.

- _Reproducción:_ cinco clientes cortaron durante la validación, con una demora artificial de 100 a 150 ms para ampliar la ventana. Quedaron 5 de 5 cupos ocupados con cero conexiones, y la siguiente conexión legítima recibió 429. También ocurre en el canal de miembros y con `trustProxy=1`.
- _Impacto:_ la ocupación se acumula hasta reiniciar en los cupos por IP, por overlay y por usuario. Los cupos globales no se veían afectados. En OBS, el cliente vuelve a consultar cada 10 s, así que el overlay se atrasa pero no se congela. El canal de miembros sí se detiene tras 8 intentos.
- _Sin medir:_ con qué frecuencia ocurre en producción.

**H-02. Iframe de Netlify en OBS.** En producción, `/obs/:token` carga `/.netlify/scripts/hud?variant=public`, que crea el iframe `nl-badge-frame`: fijo abajo a la derecha, 216 × 92 px, con el `z-index` por encima de todo y el texto "Powered by Netlify".

- _Comprobado:_ el elemento existe, y sus estilos calculados lo declaran visible y con opacidad 1.
- _No confirmado:_ en las capturas, sobre fondo blanco y sobre fondo oscuro, **no se vio nada pintado**. La CSP bloquea parte de sus estilos. Hay que probarlo en OBS Studio. Si se ve, taparía parte de la transmisión y la severidad pasaría a alta.

**H-03. Dependencias.** Los avisos de producción (`effect`, tres de `cross-spawn` y `mysql2`) llegan por `@prisma/client` a través de las herramientas de línea de comandos de Prisma. Los demás son de desarrollo: Vitest, `tinypool` y `minimatch`. No se demostró una vía de explotación en la API. La consulta de alertas de Dependabot respondió 404: están desactivadas o no son accesibles.

**H-04. CI.** `.github/workflows/ci.yml` ejecuta formato, lint, pruebas y build. No levanta PostgreSQL, no aplica migraciones y no audita dependencias. Un error en una migración o en una restricción de base llegaría a `main` con CI en verde.

**H-05. Salida voluntaria.** `POST /leave` (`run-collaborator.routes.ts:138`) no emite `removeMember`, a diferencia de la expulsión (línea 133). El excolaborador siguió recibiendo avisos de cambio. Los avisos no llevan datos, y pedirlos responde 404.

**H-06. Publicación automática.** Tras tres intentos seguidos, sin espera, el error solo queda en el log (`team-auto-publisher.ts:36`). En 150 escrituras concurrentes hubo un fallo definitivo, y el equipo publicado terminó correcto porque un cambio posterior lo corrigió. Si falla el último cambio, OBS queda atrasado hasta el siguiente. Ese caso no se reprodujo.

**H-07. Claves retiradas.** Con una clave de objeto inexistente en la copia publicada, `getPublicOverlay` devolvió nulo (`run-overlay.service.ts:270`), la API respondió 404 y OBS quedaría vacío hasta recargar la fuente. Hoy no afecta a nadie que se conozca; depende de quitar claves en el futuro.

**H-08. Cuotas.** Con solicitudes simultáneas se llegó a 28 partidas sobre un tope de 25, y a 13 colaboradores sobre 10. `SECURITY_AUDIT.md` ya acepta el desvío en las cuotas, pero no menciona el de colaboradores.

**H-09. Listado.** `run.service.ts:59` limita a 50 sin paginar ni avisar: con 60 partidas se devolvieron 50. La cuota de 25 propias lo hace poco probable; requiere sumar muchas colaboraciones. El enlace directo sigue funcionando.

**H-10. Scripts sin protección.** `run.integration.ts` y `smoke-test.ts` escriben en la base que indique `DATABASE_URL`, sin exigir que sea local. Los otros ocho sí lo comprueban.

**H-11. Reconexión.** `use-run-live-updates.ts:151` abandona tras 8 intentos sin mostrar nada. La persona puede seguir viendo datos viejos sin saberlo.

**H-12. Documentación:**

- El README dice "Fase 0" y "Tecnologías previstas", y no explica cómo levantar el proyecto.
- `apps/web/README.md` es la plantilla de Vite.
- `AGENTS.md` conserva restos del comando de PowerShell que lo generó.
- `collaboration.md` habla de tres reintentos cada 10 s; el código hace hasta 8, con espera de 5 a 60 s.
- `security-headers.md` dice que el repositorio no define cómo se sirve la SPA y supone un mismo origen.
- `docs/product` no describe las funciones existentes.

**H-13. Finales de línea.** `.gitattributes` no fija LF para `*.css`. Con `core.autocrlf=true`, `index.css` y `overlay-animations.css` quedan en CRLF y Prettier los rechaza. CI no se ve afectado.

### Resultado de los hallazgos preliminares

| Punto a confirmar                        | Resultado                | Clasificación                                            |
| ---------------------------------------- | ------------------------ | -------------------------------------------------------- |
| README desactualizado                    | Confirmado               | Defecto de documentación (H-12)                          |
| Documentación funcional incompleta       | Confirmado               | Defecto de documentación (H-12)                          |
| Restricciones de edición según el estado | **No existen**           | Función no implementada; no hay una decisión documentada |
| Sin historial persistente de eventos     | Confirmado               | Función no implementada                                  |
| Liga informativa, sin guardar victorias  | Confirmado               | Función parcial                                          |
| Límite de 50 partidas sin paginación     | Confirmado               | Limitación con efecto real en un caso poco común (H-09)  |
| Integraciones PostgreSQL fuera de CI     | Confirmado               | Brecha de proceso (H-04)                                 |
| Dependencia de una sola instancia        | Confirmado               | Decisión deliberada y documentada (ADR 0005 y 0007)      |
| Recuperación de publicaciones fallidas   | Parcial: solo 3 intentos | Riesgo (H-06)                                            |
| Estado de la auditoría de seguridad      | Desactualizada en parte  | Ver sección 9                                            |
| Formato del overlay acoplado a Pokémon   | Confirmado               | Decisión de diseño; deuda si se agregan otros elementos  |
| Sin eliminación individual de Pokémon    | Confirmado en API y web  | Función no implementada                                  |

## 12. Deuda técnica

- **Overlay acoplado a Pokémon.** El layout contiene exactamente seis espacios de equipo y un bloque de medallas. Otro tipo de elemento exige una nueva versión del formato.
- **Contratos duplicados.** API, web y motor de overlays validan o declaran las mismas formas por separado.
- **Estado en memoria.** Impide escalar y se pierde en cada reinicio.
- **Archivos grandes.** `RunOverlayEditorPage.tsx` supera las 750 líneas y concentra carga, edición y borrado.
- **Un solo bundle.** OBS descarga también el código del dashboard y la landing.
- **Logs desiguales.** La autenticación usa `console.error` en lugar del logger de Fastify.
- **Sprites externos.** El overlay depende de la disponibilidad de GitHub.
- **Datos sin limpieza.** Las sesiones vencidas se acumulan. Tampoco se encontró una purga de invitaciones.
- **Carpetas reservadas y ramas viejas.** Sugieren módulos o trabajo pendiente que no existe.

## 13. Aspectos pendientes de verificación

1. Si el iframe de Netlify se ve en OBS Studio (H-02).
2. Migraciones realmente aplicadas en Neon, backups existentes y una restauración de prueba.
3. Cantidad de instancias de la API y valor de `TRUST_PROXY` en Northflank.
4. Frecuencia real de H-01 en los logs de producción (respuestas 429 y 503 en rutas `/events`).
5. Inicio de sesión completo con Twitch en producción.
6. Que la SPA publicada corresponda a `1b3d958`. Su JavaScript tiene otro hash que el build local, algo esperable si cambia la URL de la API.
7. Accesibilidad con teclado, lector de pantalla y contraste, y el control sin nombre del editor.
8. Contenido de los `.env.example`.
9. Exactitud de medallas y topes por juego frente a una fuente externa.
10. Contenido no mergeado de `doc/update-readme`, `chore/production-deployment` y `docs/team-overlay-design`.

## 14. Conclusión sobre el estado actual del producto

Runvista cumple su recorrido principal y tiene una base sólida para una beta pública: permisos centralizados, restricciones en la base, controles contra abuso y una suite de pruebas amplia. No se encontraron pérdidas de datos ni accesos indebidos entre partidas.

Su punto débil es la confiabilidad del tiempo real en casos límite, sobre todo la fuga de cupos (H-01), junto con la falta de validación automática contra PostgreSQL. El iframe de Netlify requiere una comprobación rápida en OBS, porque puede afectar directamente lo que ve la audiencia.

En lo funcional, conviene partir de una descripción precisa: hoy Runvista **registra y muestra** el estado de una partida, pero no conoce sus reglas ni su historia. Las capturas, las reglas de los retos, el progreso de la Liga y las integraciones de Twitch más allá del login todavía no existen.

## 15. Seguimiento posterior a la auditoría

Nota agregada el 2026-12-26. Las secciones 1 a 14 describen el commit auditado (`27acefd`), donde estas correcciones no existían. La única edición sobre ese texto es la de H-01 en la sección 11: decía por error que la fuga ocupaba también los cupos globales.

**Estado.** H-01, H-05 y H-11 están corregidos en la rama `fix/realtime-reliability`, **pendientes de integración** en `main`. La revisión del cambio dio **APPROVE WITH OBSERVATIONS**, con 1292 pruebas aprobadas en 142 archivos, además de lint y build. `format:check` sigue fallando en Windows por H-13. El punto de H-12 sobre los reintentos en `collaboration.md` se actualizó en la misma rama.

**Observaciones residuales:**

| ID  | Severidad   | Observación                                                                                              |
| --- | ----------- | -------------------------------------------------------------------------------------------------------- |
| O-1 | Baja        | Si falla el refresco al reconectar, la página igual indica que está sincronizada y no reintenta          |
| O-2 | Baja        | Una conexión muerta sin aviso puede figurar como conectada; no se reprodujo                              |
| O-4 | Informativa | Mientras reintenta el propio `EventSource`, sin límite, no se avisa que los datos pueden estar atrasados |

**Validaciones pendientes en producción:**

- El canal en vivo a través del proxy de producción, incluido si corta conexiones largas.
- Los overlays dentro de OBS Studio.
- La reconexión y los avisos en Firefox y Safari, y con un lector de pantalla.
- El recorrido con sesiones reales de Twitch.
- La evolución de las respuestas 429 y 503 en las rutas `/events` después del despliegue.

### Segundo bloque: publicación en OBS (H-06 y H-07)

Nota agregada el 2026-12-26. El primer bloque (H-01, H-05 y H-11) ya está integrado en `main` (`76c493a`). Este segundo bloque se desarrolló en la rama `fix/obs-publication-reliability`.

| ID   | Estado                               | Alcance de la corrección                                                                                                |
| ---- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| H-06 | Corregido para errores transitorios  | La publicación fallida se reintenta en segundo plano, dentro de los [límites documentados](../architecture/overlays.md) |
| H-07 | Corregido para OBS                   | Una clave retirada del catálogo se lee como vacía y el resto del equipo se muestra. El panel web sigue pendiente (R-2)  |
| R-1  | Detectado en la revisión y corregido | Un cambio ya guardado llega a OBS aunque su autor pierda el acceso antes de que se publique                             |

**Precisiones sobre la auditoría.** El caso de H-06 que no se había reproducido (falla la última publicación) se reprodujo con PostgreSQL. Además, un corte de la base tenía un solo intento, no tres: solo se reintentaban los conflictos `P2034`. En H-07, una clave retirada en un Pokémon del equipo también impedía cada publicación nueva de esa partida.

**Revisión.** La primera terminó en REQUEST CHANGES por R-1. Tras la corrección, el veredicto final fue **APPROVE**, con estas validaciones:

- 1332 pruebas aprobadas en 143 archivos, además de lint y build.
- 7 integraciones aprobadas contra un PostgreSQL descartable.
- 40 rondas de ediciones, publicaciones manuales y revocación en paralelo, sin equipos desactualizados.
- 60 rondas de eliminación de la partida durante una publicación, sin snapshots huérfanos.

`format:check` sigue fallando en Windows por H-13.

**Limitaciones residuales.** Siguen abiertas y están detalladas en el [registro de deuda técnica](technical-debt.md):

- R-2, R-3 y R-4.
- Las publicaciones pendientes se pierden si la API se reinicia (P-1).
- Un corte más largo que el período de recuperación, de unos dos minutos, deja OBS atrasado hasta el próximo cambio (P-2).

**H-02 sigue abierto.** En una comprobación visual en OBS Studio no se vio el iframe de Netlify, pero continúa en el DOM.

**Validación pendiente en producción:** la recuperación de publicaciones contra Neon, el cierre ordenado de la API durante un despliegue y el overlay en OBS Studio con estos cambios.

### Tercer bloque: dependencias (H-03)

Nota agregada el 2026-12-26. El segundo bloque ya está integrado en `main` (`c457ac7`). Este se desarrolla en la rama `fix/dependency-security`, **pendiente de integración**.

**Estado: abordado para los riesgos relevantes identificados.** Siguen abiertos dos avisos, `effect` y `mysql2`, aceptados temporalmente.

| `pnpm audit`      | Críticos | Altos | Moderados | Bajos | Total |
| ----------------- | -------- | ----- | --------- | ----- | ----- |
| Completo, antes   | 3        | 4     | 3         | 1     | 11    |
| Completo, después | 0        | 2     | 0         | 0     | 2     |
| `--prod`, antes   | 1        | 4     | 0         | 0     | 5     |
| `--prod`, después | 0        | 2     | 0         | 0     | 2     |

| Paquete                          | Avisos                                                        | Severidad publicada | Clasificación en Runvista                                                 | Resultado                     |
| -------------------------------- | ------------------------------------------------------------- | ------------------- | ------------------------------------------------------------------------- | ----------------------------- |
| `cross-spawn` 7.0.6              | GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh, GHSA-w3gc-668g-rf8f | 1 crítica, 2 altas  | Potencial mitigado: solo afecta a Windows y no recibe datos externos      | Corregido con 7.1.2           |
| `minimatch` 11.0.9               | GHSA-3924-r96c-gp9w                                           | Baja                | No aplicable: los patrones salen de la configuración de ESLint            | Corregido con 11.0.10         |
| `tinypool` 1.1.1                 | GHSA-5gmw-xhrv-c9v3, GHSA-85c8-ppgw-ccpr                      | 2 críticas          | Potencial mitigado: exige contaminar antes el proceso principal de Vitest | Eliminado: Vitest 4 no lo usa |
| `vitest`, `@vitest/mocker` 3.2.7 | GHSA-82fw-gwwq-j7x9 (dos entradas), GHSA-qxg6-89mg-rqv8       | 3 moderadas         | No aplicable: no se usan el modo navegador ni los plugins afectados       | Corregido con 4.1.12          |
| `effect` 3.20.0                  | GHSA-7589-6fvf-x4pw                                           | Alta                | No aplicable: `@prisma/config` no usa `TemplateLiteral`                   | **Abierto**, aceptado         |
| `mysql2` 3.24.4                  | GHSA-f763-mv98-7rv9                                           | Alta                | No aplicable: Runvista solo usa PostgreSQL                                | **Abierto**, aceptado         |

**Cambios.**

- `cross-spawn` y `minimatch` cambian solo en `pnpm-lock.yaml`, dentro de los rangos ya declarados. No hay overrides.
- Vitest sube a 4.1.12, una versión mayor autorizada. Ahora comparte Vite 8 con la web, así que desaparecen Vite 7 y Rollup.
- `mockReset: true` en `vitest.config.ts`. Desde Vitest 4, `restoreMocks` ya no restablece los `vi.fn()` y su implementación pasaba de un test al siguiente sin que la suite fallara.
- Los tests de la web tienen su propio `tsconfig.test.json` con los tipos de Node, que antes llegaban a través de Vitest 3. El código del navegador ya no los ve.
- `@types/node` de la web pasa de 24 a 22, la versión de Node del proyecto.

**Evidencia sobre producción.** Se registraron los módulos que carga la API compilada: ninguno es `effect`, `mysql2`, `cross-spawn` ni la CLI de Prisma. Figuran en el árbol de producción porque `prisma` es dependencia peer de `@prisma/client`.

**Precisión sobre la auditoría.** `cross-spawn` llegaba por dos caminos: las herramientas de Prisma y ESLint.

**Validación.**

- Las mismas 1332 pruebas en 143 archivos que con Vitest 3, comparadas por nombre, sin omitidas. También pasan lint y build.
- 10 rondas de las pruebas de SSE, concurrencia, temporizadores y recuperación.
- 9 integraciones contra un PostgreSQL descartable y el flujo de CI en un clon limpio, en Windows.
- 7 de 8 corridas en orden aleatorio completas. En la otra, Windows no pudo crear un proceso (`spawn UNKNOWN`), un archivo no corrió y Vitest terminó con error. No se repitió en tres corridas con la misma semilla.

`format:check` sigue fallando en el árbol de Windows por H-13.

Las condiciones para reconsiderar los avisos abiertos están en el [registro de deuda técnica](technical-debt.md).

### Cuarto bloque: CI y scripts de base (H-04, H-10 y H-13)

Nota agregada el 2026-12-26. El tercer bloque (H-03) ya está integrado en `main` mediante el PR 38 (`f7a1ce5`); los avisos de `effect` y `mysql2` siguen abiertos y aceptados. Este cuarto bloque se desarrolló en la rama `chore/ci-database-validation`.

| ID   | Estado    | Alcance                                                                                                                                        |
| ---- | --------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| H-10 | Corregido | Todos los scripts que escriben en PostgreSQL usan una protección compartida                                                                    |
| H-04 | Abordado  | CI aplica las migraciones desde cero, ejecuta las integraciones y audita las dependencias. Falta marcar los checks como obligatorios en GitHub |
| H-13 | Corregido | `.gitattributes` fija LF para `*.css` y `*.html`, que tenía el mismo problema en un checkout nuevo; el contenido de los archivos no cambia     |

**Precisión sobre la auditoría.** H-10 nombraba dos scripts sin protección, pero la de los otros también se podía saltear: solo miraba el host de la URL, y `pg` da prioridad al parámetro `?host=`.

**Validación.** 1425 pruebas en 146 archivos, lint, build, `format:check` y auditoría. También pasan las 12 integraciones sobre una base vacía con las 14 migraciones.

El funcionamiento está en [validación automática](../architecture/validation.md).
