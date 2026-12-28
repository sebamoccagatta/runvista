# Identidad visual de Runvista

## Decisión

Runvista se presenta como estudio creativo para dar visibilidad a una partida en directo. La marca representa creación, seguimiento y transmisión de videojuegos; no representa a una franquicia. El módulo funcional actual es Pokémon: la landing lo declara y su escena usa datos ficticios marcados como demostración. No se anuncian juegos ni funciones inexistentes.

La identidad combina una base de grafito con superficies sobrias, albaricoque para acción y periwinkle para foco y selección. Todas las superficies de la aplicación usan modo oscuro, incluida la landing pública, las herramientas del creador y las pantallas de utilidad (invitación y error). La composición editorial distingue presentación de operación; los niveles de grafito separan contenido y controles, conservando la misma marca, tipografía e iconografía. `color-scheme: dark` mantiene coherentes los controles nativos.

## Sistema visual

- Canvas de trabajo `#14151C`, superficies `#1D1F29` y `#272A36`.
- Canvas público y operativo `#14151C`, texto principal `#F3F2F7`, secundario `#B2B4C5` y metadatos `#9195AA`.
- Acción `#FFBE98` con texto `#211712`; foco y selección `#BDB7FF` en toda la interfaz.
- Confirmación `#83D9B4`; peligro `#FF9AA6`. Twitch conserva su variante de acceso coherente.
- Bricolage Grotesque variable para marca y titulares; Manrope variable para texto y controles. Archivos WOFF2 latinos locales (aproximadamente 109 KB entre ambas), `font-display: swap`, licencias SIL OFL incluidas en `apps/web/public/fonts`. Los assets provienen de Google Fonts y no requieren conexiones externas en ejecución.
- El símbolo propio sintetiza un encuadre y una señal de avance. Los iconos de interfaz comparten trazo, tamaño y proporción; no se incorpora una dependencia de iconos.
- Radios moderados, bordes para delimitar controles, sin sombras o degradados decorativos. Los números solo representan datos reales o posiciones del equipo.

## Superficies y composición

La landing demuestra una escena ilustrativa, con el gameplay como centro y el equipo como overlay. El estudio del creador incorpora navegación lateral plegable en escritorio e inferior en móvil. El dashboard funciona como biblioteca de partidas; la gestión prioriza equipo y progreso por encima de administración. El editor mantiene lienzo, toolbar e inspector con grupos plegables y apariencia avanzada secundaria.

Rutas existentes: `/` (presentación), `/app` (biblioteca), `/app/runs/:id` y sus secciones (estudio, ver [B7.1](#actualización-b71)), `/app/runs/:id/overlays` (editor), `/app/runs/:id/overlays/:overlayId/preview` (preview), `/obs/:token` (salida pública para OBS), `/invite/:token` (invitación) y galería de componentes solo en desarrollo. No hay actualmente una página pública de seguimiento separada del overlay: el rediseño no inventa esa superficie ni sugiere que exista.

## Arquitectura y límites

Los componentes visuales compartidos permanecen en `packages/ui`, sin solicitudes HTTP ni reglas de negocio. Las páginas y permisos permanecen en `apps/web`. No cambian autenticación, API, persistencia, modelos o reglas de publicación.

Las fuentes nuevas se aplican dentro de `.runvista-shell`. Las páginas OBS/preview quedan fuera del shell, mantienen fondo transparente y la pila de sistema anterior; el renderer conserva las fuentes y estilos del layout guardado. Las preferencias de movimiento reducido afectan a la interfaz, sin alterar tiempos o animaciones configurables del overlay. El estilo del módulo Pokémon es contenido específico dentro de una marca extensible.

## Actualización: B7.1

Decisiones visuales aprobadas para la biblioteca y el estudio. La identidad se llama **Ruta de partida**: una línea punteada con hitos une los momentos de una aventura. Aparece en la bienvenida, la navegación, el resumen y las medallas, y no se usa como decoración suelta. La paleta, las tipografías y el isotipo de este documento se conservan.

- **Biblioteca (`/app`):** cabecera superior, sin barra lateral. Las partidas se ven en cuadrícula o lista, y la elección se recuerda en el navegador. «Abrir partida» es una acción de texto en albaricoque.
- **Estudio (`/app/runs/:id`):** cabecera con la partida y su estado, y barra lateral de 232 px que se contrae a 64 px; la preferencia se recuerda en el navegador. Entre 768 y 1023 px queda contraída.
- **Móvil (menos de 768 px):** navegación inferior con Resumen, Pokémon y Progreso. **Más** reúne las herramientas y solo la ve el dueño, porque un colaborador no tiene ninguna.
- **Firma:** «Created by Woden» en el pie de la biblioteca y del estudio.
- **Diálogos:** cabecera y acciones fijas; se desplaza el cuerpo. No se cierran con un toque afuera ni durante una operación.

### Rutas, anclas y permisos

- Cada sección tiene su URL: `/pokemon`, `/progress`, `/overlays`, `/settings` y `/collaborators`, debajo de `/app/runs/:id`. La pestaña de Pokémon va en `?tab=box` o `?tab=cemetery`.
- Los enlaces guardados siguen sirviendo. `#equipo-partida` y `#registrar-pokemon` llevan a Pokémon, y `#progreso-partida`, a Progreso. Cualquier otra ancla queda en el Resumen.
- Las secciones del dueño no se montan para un colaborador, así que tampoco piden sus datos. La autorización real sigue siendo de la API.
- La publicación manual del equipo se decide en [0002](0002-publicacion-automatica-equipo.md#actualización-b71).
