# MVP Pokémon: especificación funcional

Fecha: 2026-12-27. Base analizada: `main` en `277d0b2`.

Describe qué debe hacer el producto. El cómo está en la [arquitectura del MVP](../architecture/pokemon-mvp.md) y el orden de trabajo en el [plan de lanzamiento](mvp-release-plan.md).

**Estado:** alcance y [17 decisiones](#decisiones-aprobadas) aprobados el 2026-12-27. El avance está en el [plan](mvp-release-plan.md#estado).

**Cómo leerlo**

- Todo lo que no lleva marca es un **requisito aprobado**.
- **D-n** remite a la [decisión aprobada](#decisiones-aprobadas) que lo define.
- **Por resolver** señala un detalle de implementación. No cambia el alcance y se cierra en su bloque ([lista completa](../architecture/pokemon-mvp.md#detalles-por-resolver)).

## Alcance

- Partidas individuales de Pokémon, cada una independiente. No hay reintentos.
- La colaboración existente se mantiene como asistencia al propietario.
- Todas las funciones del MVP se publican juntas, cuando estén completas y validadas.

## Roles y permisos

| Operación                                           | Propietario | Colaborador | Respecto de hoy                              |
| --------------------------------------------------- | ----------- | ----------- | -------------------------------------------- |
| Ver partida, Pokémon y progreso                     | Sí          | Sí          | Igual                                        |
| Registrar, editar y mover Pokémon                   | Sí          | Sí          | Igual                                        |
| Reordenar el equipo                                 | Sí          | Sí          | Nueva                                        |
| Evolucionar, registrar muerte y revivir             | Sí          | Sí          | Nueva como acción propia                     |
| Anular una muerte, resurrección o evolución errónea | Sí          | Sí          | Nueva                                        |
| Registrar y corregir encuentros fallidos            | Sí          | Sí          | Nueva                                        |
| Marcar medallas                                     | Sí          | Sí          | Igual                                        |
| Marcar combates de la Liga                          | Sí          | Sí          | Nueva                                        |
| Confirmar una excepción a una regla                 | Sí          | Sí          | Nueva                                        |
| Ver historial y estadísticas                        | Sí          | Sí          | Nueva, con el nombre de cada autor (D-08)    |
| Ver las reglas de la partida                        | Sí          | Sí          | **Amplía la lectura del colaborador** (D-09) |
| Modificar reglas y modalidad                        | Sí          | No          | Igual: hoy es parte de la configuración      |
| Modificar la configuración general                  | Sí          | No          | Igual                                        |
| Crear, editar y completar objetivos                 | Sí          | No          | Nueva                                        |
| Configurar overlays y enlaces de OBS                | Sí          | No          | Igual                                        |
| Administrar colaboradores                           | Sí          | No          | Igual                                        |
| Finalizar y reabrir la partida                      | Sí          | No          | Igual: hoy se cambia el estado al editar     |
| Eliminar definitivamente un Pokémon                 | Sí          | No          | Nueva: hoy no se puede                       |
| Editar o eliminar la partida                        | Sí          | No          | Igual                                        |
| Salir de la partida                                 | No          | Sí          | Igual                                        |

Ningún permiso actual del colaborador se quita. La API decide siempre; la interfaz solo oculta lo que no corresponde.

## Pokémon

Equipo, caja y cementerio siguen en una única sección. No hay un módulo de encuentros.

### Registro

- Un modal reutilizable reemplaza al formulario fijo. Hay **una sola** acción principal de registro.
- Conserva especie, forma, apodo, nivel, Poké Ball, objeto y shiny.
- Suma ubicación de captura y forma de obtención, ambas opcionales, y las excepciones a reglas cuando correspondan.
- No se elige el destino: ocupa la primera posición libre del equipo y, si está completo, va a la caja. Nunca reemplaza a otro Pokémon.
- Dos registros simultáneos obtienen lugares distintos.

### Edición

- Reutiliza los campos del registro.
- Corrige datos sin crear acontecimientos. Cambiar la especie desde la edición es una **corrección**, no una evolución.
- Un Pokémon sin ubicación es válido siempre.

### Movimientos

| Desde      | Hacia      | Condición                                  |
| ---------- | ---------- | ------------------------------------------ |
| Equipo     | Caja       | Ninguna                                    |
| Caja       | Equipo     | Tiene que haber una posición libre         |
| Equipo     | Equipo     | Reordena o intercambia posiciones ocupadas |
| Equipo     | Cementerio | Es registrar una muerte                    |
| Caja       | Cementerio | Es registrar una muerte                    |
| Cementerio | Caja       | Es revivir                                 |

No hay intercambio directo entre equipo y caja. El reordenamiento admite arrastrar y soltar y siempre ofrece botones equivalentes, usables con teclado.

### Evolución

- Modal reducido: especie actual, especie nueva, vista previa y nivel opcional.
- Admite cualquier especie como destino, para las evoluciones aleatorias.
- Conserva identidad, origen, apodo, posición, shiny, Poké Ball y objeto. No crea otro Pokémon.
- La forma se limpia, salvo que se elija una de la nueva especie.

**Habilidades y movimientos quedan fuera del MVP.** No forman parte del modelo actual, así que evolucionar no los conserva ni los valida.

### Muerte y resurrección

- Registrar una muerte envía al cementerio, con causa y detalles opcionales.
- Revivir envía siempre a la caja, aunque haya lugar en el equipo. La muerte sigue en el historial.
- La cantidad de muertes y la cantidad actual en el cementerio son datos distintos.
- Anular una muerte errónea devuelve al Pokémon a su posición del equipo, si estaba en el equipo y sigue libre. En cualquier otro caso va a la caja (D-14).

### Correcciones

| Situación                         | Acción                 | Efecto en estadísticas                                                           | Historial                               |
| --------------------------------- | ---------------------- | -------------------------------------------------------------------------------- | --------------------------------------- |
| Muerte real                       | Registrar muerte       | Suma una muerte                                                                  | Acontecimiento                          |
| Resurrección legítima             | Revivir                | Suma una resurrección                                                            | Acontecimiento; la muerte se conserva   |
| Muerte registrada por error       | Anular la muerte       | La muerte deja de contar                                                         | Queda marcada como anulada              |
| Resurrección registrada por error | Anular la resurrección | Deja de contar; vuelve al cementerio **sin** sumar otra muerte                   | Queda marcada como anulada              |
| Evolución registrada por error    | Anular la evolución    | Deja de contar; vuelve la especie anterior. Un nivel editado después se conserva | Queda marcada como anulada              |
| Dato mal cargado                  | Editar                 | Ninguno                                                                          | Solo si cambia la especie               |
| Registro que nunca debió existir  | Eliminar (propietario) | Deja de contar todo lo suyo                                                      | Una corrección con autor y fecha (D-10) |

Solo se puede anular el **último** hecho vigente de cada Pokémon. Anular uno intermedio dejaría una secuencia imposible.

**Eliminar** no es cambiar de estado: es declarar que el registro nunca debió existir. Por eso también baja los totales. La confirmación lo advierte antes de guardar. Se anulan los acontecimientos del Pokémon y queda una corrección con especie, apodo, autor y fecha (D-10).

## Capturas y ubicaciones

- La ubicación se elige de un catálogo por videojuego o se escribe a mano. El texto libre está siempre disponible.
- Formas de obtención: captura salvaje, inicial, regalo, estático, fósil, huevo, intercambio, especial u otro, y sin especificar.
- Una vista desplegable dentro de Pokémon resume y filtra las capturas por ubicación. No permite registrar desde ahí.
- La validación mira equipo, caja, cementerio y encuentros fallidos. Morir, evolucionar o revivir **no** libera la oportunidad.
- Se admiten excepciones, por ejemplo una captura extra de una ruleta del canal, cargada a mano.

**Disponibilidad de datos (verificada en PokeAPI el 2026-12-27).** Es la limitación más importante de esta sección:

| Aspecto                   | Resultado                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------- |
| Juegos con encuentros     | 32 de los 38 que admite Runvista                                                                  |
| Juegos **sin** encuentros | Diamante Brillante, Perla Reluciente, Leyendas: Arceus, Escarlata, Púrpura y Leyendas: Z-A        |
| Nombres en español        | Solo Hoenn, Kalos y Alola. Kanto, Johto, Sinnoh, Teselia, Galar, Hisui y Paldea no tienen ninguno |

**Reglas del catálogo (D-05)**

- Se muestra el nombre oficial en español cuando hay una fuente verificada.
- Si no lo hay, se muestra el nombre que da la fuente, con su idioma señalado. **No se inventan traducciones.**
- Una ubicación puede tener nombres alternativos, por ejemplo el inglés. Sirven para buscarla y para reconocer que un texto libre se refiere al mismo lugar.
- Los juegos sin datos usan texto libre.

### Qué consume la oportunidad de captura (D-06)

El propietario elige, por partida, qué formas de obtención consumen la oportunidad de una ubicación. Configuración inicial:

| Consume                                 | No consume                                                    |
| --------------------------------------- | ------------------------------------------------------------- |
| Salvaje, estático y **sin especificar** | Inicial, regalo, fósil, huevo, intercambio, y especial u otro |

Un encuentro fallido siempre consume: solo se registra cuando gastó la oportunidad. Cambiar esta configuración afecta solo a las acciones futuras.

### Encuentros fallidos

- Acción secundaria dentro de Pokémon. Se cargan solo los que consumen una oportunidad de captura.
- Cada uno guarda ubicación, especie opcional, motivo opcional, fecha y autor.
- Se pueden corregir y eliminar.

## Modalidades y reglas

Una modalidad es una configuración inicial que se puede cambiar, no un modo de juego distinto. Cada regla está **desactivada**, es **informativa** o es **automática con advertencia**.

- Una advertencia se puede confirmar siempre, con un motivo opcional. La confirmación queda registrada con acción, regla, fecha y autor.
- La confirmación vale **solo para la acción y la situación que se mostraron**. Si algo relevante cambió mientras tanto, por ejemplo porque un colaborador capturó en la misma ubicación, no se guarda nada y se muestra el aviso actualizado.
- Confirmar una excepción no cambia la regla.
- Integridad, permisos y capacidad del equipo **no** son reglas del desafío: no admiten excepción.
- Cambiar una regla afecta solo a las acciones futuras.

### Qué puede validar Runvista

| Regla                   | Automática | Cuándo se evalúa                                              | Requisito o límite                                                |
| ----------------------- | ---------- | ------------------------------------------------------------- | ----------------------------------------------------------------- |
| Capturas por ubicación  | Sí         | Registro y encuentro fallido, si hay ubicación                | Sin ubicación no avisa. Mira las formas que consumen (D-06)       |
| Muerte permanente       | Sí         | Revivir                                                       | —                                                                 |
| Límite de nivel         | Sí         | Registro en equipo, pasar al equipo, subir nivel, evolucionar | Sin nivel cargado no avisa                                        |
| Duplicados              | Sí         | Registro                                                      | Requiere un catálogo de familias evolutivas que hoy no existe     |
| Cláusula shiny          | Sí         | Exime de ubicación y duplicados                               | —                                                                 |
| Evoluciones aleatorias  | Sí         | Evolucionar                                                   | Si no se permiten, avisa al salir de la familia. Mismo catálogo   |
| Restricción de tipos    | Sí         | Registro y evolución                                          | Requiere un catálogo de tipos. No sirve si el juego los randomiza |
| Restricción de especies | Sí         | Registro y evolución                                          | Lista elegida por el propietario                                  |
| Reglas personalizadas   | No         | Nunca                                                         | Solo texto informativo                                            |

Runvista no puede validar objetos usados en combate, modo de combate, orden de encuentros ni nada que no se haya registrado.

### Familias y duplicados (D-15)

Un Pokémon ocupa **todas las familias evolutivas por las que pasó legítimamente**: la de su registro y la de cada evolución vigente. Con evoluciones aleatorias pueden ser varias. No cuentan:

- las evoluciones anuladas;
- las especies que se corrigieron por estar mal cargadas;
- los Pokémon eliminados.

De un Pokémon anterior al MVP solo se conoce la especie que tenía al empezar el historial. Las anteriores no se suponen.

### Valores iniciales por modalidad

Aprobados (D-03). ⚠ = advierte, ℹ = informativa, — = desactivada.

| Regla                   | Normal | Nuzlocke          | Hardcore Nuzlocke                            | Randomlocke | Hardcore Randomlocke                         | Personalizado |
| ----------------------- | ------ | ----------------- | -------------------------------------------- | ----------- | -------------------------------------------- | ------------- |
| 1 captura por ubicación | —      | ⚠                 | ⚠                                            | ⚠           | ⚠                                            | —             |
| Muerte permanente       | —      | ⚠                 | ⚠                                            | ⚠           | ⚠                                            | —             |
| Límite de nivel         | ℹ      | ℹ                 | ⚠                                            | ℹ           | ⚠                                            | ℹ             |
| Duplicados              | —      | —                 | —                                            | —           | —                                            | —             |
| Cláusula shiny          | —      | —                 | —                                            | —           | —                                            | —             |
| Evoluciones aleatorias  | —      | —                 | —                                            | Permitidas  | Permitidas                                   | —             |
| Restricción de tipos    | —      | —                 | —                                            | —           | —                                            | —             |
| Restricción de especies | —      | —                 | —                                            | —           | —                                            | —             |
| Textos informativos     | —      | Apodo obligatorio | Apodo; sin objetos en combate; modo Mantener | Apodo       | Apodo; sin objetos en combate; modo Mantener | —             |

- **Duplicados y shiny** son cláusulas opcionales: empiezan desactivadas en las seis y el propietario las activa si las usa.
- **Monotype y Egglocke no son modalidades.** Se arman desde Personalizado: Monotype con la restricción de tipos; Egglocke con el límite de capturas y un texto propio que explique el reemplazo por huevos.

Hoy existen cuatro tipos: Normal, Nuzlocke, Randomlocke y Personalizado. Son una etiqueta: ninguna regla se aplica.

**Partidas existentes:** conservan su etiqueta y quedan **sin reglas activas**. El propietario las activa cuando quiera.

## Progreso

- Se conservan medallas, topes por líder, la Liga informativa y el aumento porcentual de niveles rivales.
- Se pueden marcar los combates de la Liga superados.
- Los objetivos son manuales, los administra solo el propietario y se marcan como completados a mano.
- El límite de nivel puede ser automático, personalizado o estar desactivado. Solo genera advertencias.
- No se muestra un porcentaje general de progreso.

**Límite de nivel (D-07)**

- _Automático:_ tope del próximo líder sin vencer y, con todas las medallas, del próximo rival de la Liga. Aplica el aumento porcentual, como hoy.
- _Personalizado:_ un nivel final por medalla o rival. **No** se le suma el aumento porcentual: vale lo que escribió el propietario. Lo que no se personaliza usa el automático.
- _Juegos sin medallas_ (Sol, Luna, Ultrasol, Ultraluna, Leyendas: Arceus y Leyendas: Z-A): un único número, que se cambia a mano.

Se advierte al cruzar el límite, no en cada nivel posterior.

**Cobertura de la Liga hoy:** Espada y Escudo solo incluyen al campeón. Oro, Plata, Cristal y sus remakes solo incluyen la primera Liga. Ampliarlas queda pospuesto (D-16).

## Ciclo de vida

| Estado funcional | Estados actuales que le corresponden |
| ---------------- | ------------------------------------ |
| En curso         | Borrador, En curso y Pausada         |
| Completada       | Completada                           |
| Perdida          | No existe hoy                        |
| Abandonada       | Abandonada                           |

- Finalizar es manual y exclusivo del propietario. Vencer al campeón no finaliza la partida.
- Una partida finalizada con esta acción conserva todo, se puede consultar, es de solo lectura y mantiene sus overlays y enlaces.
- Reabrir no reinicia datos ni crea un intento.

**Partidas finalizadas antes del MVP (D-01).** Hoy el estado no restringe nada: una partida "Completada" o "Abandonada" se puede seguir editando. Esas partidas **conservan ese comportamiento**. El propietario puede cerrarlas con la acción nueva cuando quiera; recién entonces pasan a solo lectura.

**Qué se puede hacer con la partida finalizada (D-11)**

| Permitido                                                         | Bloqueado hasta reabrir                                                |
| ----------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Consultar todo; reabrir; eliminar la partida                      | Título, descripción, configuración y reglas                            |
| Quitar colaboradores, cancelar invitaciones y salir de la partida | Pokémon, progreso, encuentros, objetivos; crear o aceptar invitaciones |
| Ver, revocar y renovar enlaces de OBS                             | Crear, editar o eliminar diseños de overlay                            |

Las operaciones de seguridad siguen siempre disponibles: si se filtra un enlace, el propietario lo revoca sin reabrir la partida.

## Historial y estadísticas

Se registran: Pokémon registrado, encuentro fallido, evolución, muerte, resurrección, medalla, combate de Liga, objetivo completado, excepción, cambio de reglas, finalización, reapertura y corrección relevante.

No se registran: cambios de nivel, apodo u objeto, reordenamientos, movimientos entre equipo y caja, ni cambios de diseño.

El historial es de consulta, con filtros y paginación. Indica fecha y **nombre visible del autor**, también a los colaboradores (D-08). Si la cuenta ya no existe, dice "Usuario eliminado".

El tamaño del historial **nunca impide** registrar una captura, una muerte ni otra acción legítima. La protección frente al abuso no puede borrar acontecimientos necesarios ni alterar las estadísticas. El mecanismo está [por resolver](../architecture/pokemon-mvp.md#protección-frente-al-abuso).

### Estadísticas

| Dato                                           | De dónde sale                                                |
| ---------------------------------------------- | ------------------------------------------------------------ |
| Registrados, en equipo, en caja, en cementerio | Pokémon actuales de la partida                               |
| Muertes totales válidas                        | Muertes no anuladas, más las bajas sin acontecimiento propio |
| Resurrecciones, evoluciones, excepciones       | Acontecimientos no anulados                                  |
| Encuentros fallidos, objetivos completados     | Sus listas en la partida                                     |
| Medallas y Liga                                | Marcas de progreso                                           |

No hay contadores personalizados ni totales guardados.

### Partidas anteriores al MVP

- Sus evoluciones, resurrecciones y muertes pasadas **no se conocen**. Se muestra "Sin datos anteriores al historial", no un cero.
- Las bajas actuales sí son un hecho. Se cuentan como mínimo conocido, por ejemplo "4 o más", sin fecha ni causa inventadas.
- **Una baja histórica no desaparece por un cambio de estado.** Si ese Pokémon revive, la baja sigue contando. Si vuelve a morir, son dos.
- Solo dejan de contar si se anulan como error o si el propietario elimina el Pokémon.

Los resultados esperados, secuencia por secuencia, están en los [criterios de aceptación](mvp-release-plan.md#secuencias-de-estadísticas).

## Overlays

Se conservan diseños, enlaces, geometría, estilos, animaciones y sincronización. **Ningún overlay existente puede cambiar de aspecto ni dejar de funcionar** por el lanzamiento.

### Editor

- Pantalla completa, sin navegación general, sin doble desplazamiento.
- Barra superior con acciones, elementos a la izquierda, lienzo al centro, propiedades a la derecha y controles de zoom.
- Propiedades agrupadas en contenido, apariencia, y posición y dimensiones.
- El acceso a OBS se abre en un modal.
- Se mantienen la edición individual de las seis posiciones y su movimiento conjunto.
- Al guardar un diseño, OBS se actualiza solo (D-13). Los cambios sin guardar no llegan a la transmisión.

| Control                               | En el MVP                                          |
| ------------------------------------- | -------------------------------------------------- |
| Selección desde lienzo y listado      | Sí                                                 |
| Visibilidad                           | Sí                                                 |
| Bloqueo de movimiento                 | Sí, por elemento                                   |
| Orden visual                          | Sí: subir y bajar en el listado                    |
| Zoom, ajustar a pantalla y cuadrícula | Sí; son preferencias locales, no parte del diseño  |
| Agrupación                            | Solo la existente del equipo. No hay grupos libres |
| Deshacer y rehacer                    | No. Se mantiene descartar cambios sin guardar      |
| Rotación, capas anidadas, imágenes    | No: serían un editor de propósito general          |

### Elementos

| Categoría    | Elementos                                               |
| ------------ | ------------------------------------------------------- |
| Pokémon      | Equipo, cementerio                                      |
| Progreso     | Medallas, límite de nivel, Liga, objetivos              |
| Estadísticas | Obtenidos, muertes, encuentros fallidos, resurrecciones |
| Información  | Reglas, texto personalizado                             |

El texto personalizado es estático. El resto se actualiza solo.

Límites iniciales, por resolver en B6: 20 elementos adicionales por diseño; hasta 24 Pokémon del cementerio, los más recientes primero; hasta 10 reglas y 10 objetivos; textos de 200 caracteres. Lo que no entra se resume como "+N".

**Privacidad.** Un overlay contiene solo los datos de sus elementos visibles. Nunca incluye autores, causas de muerte, motivos, colaboradores ni configuración.

### Pantallas pequeñas (D-12)

- _Desde 1280 px:_ tres paneles.
- _De 768 a 1279 px:_ lienzo y un panel a la vez.
- _Menos de 768 px:_ ver el diseño, mostrar u ocultar elementos, editar textos y gestionar el enlace de OBS. Sin arrastrar en el lienzo, con un aviso claro.

## Experiencia de usuario

- Se conserva la [identidad visual](../decisions/0004-identidad-visual.md), incluida la firma Created by Woden.
- El menú lateral pasa a ser contextual y colapsable. Dentro de una partida: Resumen, Pokémon, Progreso, Historial, Overlays, Configuración y Colaboradores.
- El colaborador no ve Overlays, Configuración ni Colaboradores. Desde Resumen puede consultar las reglas y salir de la partida.
- La biblioteca separa propias y compartidas, en curso y finalizadas, con un resumen y una acción principal: **Continuar** o **Consultar**.
- Las ilustraciones por región son estáticas y propias. No se suben imágenes.
- La landing conserva su diseño. Su contenido se actualiza con el MVP completo, sin anunciar funciones incompletas.
- Tamaños a validar: 1366 × 768, 1920 × 1080, monitores secundarios y móviles.

## Compatibilidad

- Se conservan partidas, Pokémon, posiciones, cementerio, medallas, configuración, colaboradores, overlays y enlaces de OBS.
- No se pide completar ubicaciones pasadas ni se crean acontecimientos anteriores al MVP.
- No se activa ninguna restricción nueva en una partida existente sin que el propietario lo decida.

## Fuera del MVP

Habilidades y movimientos; ampliación de Ligas incompletas; Monotype y Egglocke como modalidades propias; reintentos; Soul Link; versus; otros videojuegos; contadores personalizados; temporizadores; sincronización con emuladores; páginas públicas de partidas; comandos de Twitch; integración con ruletas; módulo de encuentros; intercambio directo entre equipo y caja; alertas animadas generales; editor gráfico universal; control de escenas de OBS; moderación de Twitch; aplicación de escritorio; comparación entre partidas; biblioteca pública de plantillas.

Ninguna puede entrar como requisito técnico indirecto.

## Decisiones aprobadas

Aprobadas el 2026-12-27. Cambiar una requiere una aprobación nueva.

| ID   | Tema                         | Decisión                                                                                                                                 | Bloque  |
| ---- | ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| D-01 | Partidas ya finalizadas      | Conservan su comportamiento actual: siguen editables                                                                                     | B1, B5a |
| D-02 | Historial                    | Tabla independiente                                                                                                                      | B1      |
| D-03 | Modalidades                  | Seis: Normal, Nuzlocke, Hardcore Nuzlocke, Randomlocke, Hardcore Randomlocke y Personalizado. Duplicados y shiny, desactivadas al inicio | B4      |
| D-04 | Formato de overlays          | El layout v2 no cambia. Los elementos nuevos se guardan aparte                                                                           | B1, B6  |
| D-05 | Ubicaciones                  | Oficiales en español como prioridad, nombres alternativos y texto libre. Sin traducciones inventadas                                     | B3      |
| D-06 | Consumo de la captura        | El propietario configura qué formas de obtención consumen; valores iniciales en [Capturas](#qué-consume-la-oportunidad-de-captura-d-06)  | B4      |
| D-07 | Límite personalizado         | Es el nivel final: no recibe el aumento porcentual                                                                                       | B4, B5b |
| D-08 | Autores en el historial      | Se muestra el nombre visible de cada autor                                                                                               | B5b     |
| D-09 | Reglas y colaboradores       | Las consultan, no las modifican                                                                                                          | B4      |
| D-10 | Eliminar un Pokémon          | Se anulan sus acontecimientos y queda una corrección con autor y fecha                                                                   | B2      |
| D-11 | Partida finalizada           | Solo lectura, con las operaciones de seguridad disponibles                                                                               | B1, B5a |
| D-12 | Editor en pantallas pequeñas | Capacidades reducidas                                                                                                                    | B8      |
| D-13 | Guardar un diseño            | Actualiza OBS automáticamente                                                                                                            | B6      |
| D-14 | Anular una muerte            | Recupera la posición anterior si corresponde y está libre; si no, caja                                                                   | B2      |
| D-15 | Duplicados                   | Cuentan todas las familias por las que pasó legítimamente, según los acontecimientos válidos                                             | B4      |
| D-16 | Ligas incompletas            | Pospuesto                                                                                                                                | —       |
| D-17 | Desarrollo y publicación     | Rama de integración y un único PR final. **Sin staging en la nube** ni infraestructura nueva: se valida en local y en CI                 | B0      |
