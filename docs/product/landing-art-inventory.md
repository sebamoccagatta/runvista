# Landing: inventario de arte

Estado: las dos ilustraciones definitivas (`landing-hero-landscape.webp` y
`landing-finale-horizon.webp`) están integradas en `apps/web/src/assets/landing/`. El arte
vectorial de `apps/web/src/pages/landing/art.tsx` se mantiene como respaldo: si falta un archivo,
el slot muestra el SVG correspondiente sin cambios de código.

Reglas comunes

- Paleta: durazno `#ffbe98`, lavanda `#bdb7ff`, grafito `#14151c` / `#1d1f29` / `#272a36`, texto `#f3f2f7`.
- Sin azul eléctrico, púrpura intenso, RGB gamer ni estética de Woden. Sin referencias nórdicas.
- Pokémon como parte de la escena, nunca como identidad exclusiva. Runvista no es solo Pokémon.
- Exportar en WebP (principal) con AVIF opcional. El formato y el peso objetivo de cada recurso están en su sección.

## 1. `landing-hero-landscape`

- Uso: fondo de la escena del hero (`HeroScene.tsx`, `ArtSlot name="landing-hero-landscape"`).
- Dimensiones: 2400 × 1350 px (16:9), con margen de 10% a cada lado para encuadres en móvil (4:3).
- Formato: WebP calidad 82, AVIF opcional. Peso objetivo < 180 KB.
- Dirección: paisaje de aventura estilizado al atardecer, cordilleras en chevrón, colinas y un
  camino que sube hacia un sol de durazno. Debe sentirse como un mapa ilustrado, no como foto.
- Composición: el camino entra por la parte inferior central y sube a la derecha. El sol queda
  arriba a la derecha. Dejar la zona superior izquierda despejada para el título de la escena.
  Los Pokémon se superponen encima en el HTML, así que el suelo bajo ellos debe ser legible.
- Paleta: fondo `#181924` → `#2b2a42` → `#5a4756` → `#8f6a62` en el cielo; sol `#ffbe98`;
  luz de lavanda `#bdb7ff` en las estrellas y crestas.
- Prompt sugerido (generador de imágenes):
  > Stylized adventure landscape, illustrated map feel, dusk sky moving from deep indigo to warm
  > peach near the horizon, layered mountain ridges in chevron shapes, a winding dotted path rising
  > toward a large peach sun on the right, soft lavender highlights, no text, no characters, flat
  > shapes with subtle grain, editorial game-art composition, 16:9, clean negative space top-left.

## 2. `landing-finale-horizon`

- Uso: fondo del cierre (`FinaleHorizon`, `ArtSlot name="landing-finale-horizon"`).
- Dimensiones: 2400 × 900 px, encuadre inferior (la parte superior se difumina en el fondo).
- Formato: WebP calidad 80. Peso objetivo < 120 KB.
- Dirección: el camino llega a un horizonte y termina en el isotipo de Runvista, que aparece como
  destino. Debe transmitir "el final de la ruta es compartir".
- Composición: el camino de izquierda a derecha, con hitos en "D" y el isotipo grande sobre el sol.
  El texto del CTA va a la izquierda, así que mantener esa zona en tonos oscuros.
- Paleta: grafito de fondo, lavanda en los hitos secundarios, durazno en el camino y el sol.
- Prompt sugerido:
  > Wide horizon at dusk, a dashed peach path crossing dark graphite hills toward a glowing sun,
  > waypoint markers shaped like a rounded D, small lavender stars, no text, no characters, flat
  > shapes, subtle grain, lots of empty dark space on the left, 3:2.

## 3. Medallas y Pokémon

No requieren arte nuevo. Se usan los sprites reales de PokeAPI (`getPokemonSpriteUrls`) y las
imágenes de medalla de `getGameBadges`, con el escudo vectorial de `BadgeIcon` como respaldo.

## 4. Marcadores y firma

- Isotipo y forma "D": ya existen en `packages/ui` (`BrandMark`) y en `art.tsx` (símbolo
  `route-stop`). Si se rediseña el isotipo, actualizar ambos.
- Firma Created by Woden: sin cambios, archivo `apps/web/src/assets/woden/woden-isotipo-blanco.svg`.

## Verificación de slots

`ArtSlot` busca `apps/web/src/assets/landing/<nombre>.{webp,avif,png,jpg}` en tiempo de build. Al
agregar un archivo, probar en 1920, 1366, 768 y 390 px: el encuadre debe conservar la zona donde
el texto y los Pokémon se superponen.

## Notas de integración

- Hero (16:9): los Pokémon se posicionan en % sobre el camino de la ilustración
  (`.hero-actor-*` en `index.css`). Si se cambia la imagen, reubicarlos. En móvil (4:3) la imagen se
  recorta por los lados con `object-position: 70% 50%` para conservar el sol y el camino.
- Cierre (8:3): el arte y el isotipo viven en `.landing-finale-canvas`, un lienzo con la
  proporción de la imagen que siempre cubre la sección y se ancla abajo a la derecha. El isotipo
  oficial (`BrandMark`) se renderiza aparte, en silueta grafito sobre el sol (`left: 82%`,
  `top: 33%`). Si el sol de una imagen nueva cae en otro punto, ajustar esas dos coordenadas y las
  del SVG de respaldo.
- El texto del cierre se apoya en un velo de la sección (`.landing-finale::after`), no del lienzo.
- Las imágenes son decorativas (`alt=""`, `aria-hidden`). El hero se carga con prioridad alta y el
  cierre en diferido.
- La paleta de las ilustraciones tira a violeta oscuro en montañas y nubes, más saturada que
  `#bdb7ff`. Se aprobó así en la validación visual final del rediseño.
