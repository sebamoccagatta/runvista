# 0008. Objetos equipados

- **Estado:** aceptada
- **Fecha:** 2026-12-09

## Contexto

Los streamers quieren mostrar en el overlay el objeto que lleva cada Pokémon, como se ve en el juego. Hoy el overlay solo muestra apodo, especie, nivel y Poké Ball.

## Decisión

- **Catálogo curado** en `@runvista/pokemon/held-items`, con 290 entradas usadas como objeto equipado. Cada entrada tiene `key`, nombre en español, categoría e `imageUrl` del repositorio de sprites de PokeAPI. Los datos se generan con `pnpm --filter @runvista/pokemon run generate:held-items`, que valida cada clave, nombre y sprite contra PokeAPI y no escribe nada si alguno falla.
- **Persistencia:** `RunPokemon.heldItem String? @db.VarChar(40)`, con la clave del catálogo o `null`. La API valida la clave contra el catálogo.
- **Overlay:**
  - Por espacio, `showItem` (booleano, activo por defecto).
  - En el estilo común, un grupo `item` con la esquina y el tamaño. Cada espacio lo puede ajustar con el mecanismo de estilo por posición que ya existe.
  - El icono se dibuja sobre la tarjeta, anclado a la esquina elegida, con la misma sombra que las medallas. Su tamaño es proporcional a la tarjeta, así que no altera la etiqueta ni el sprite.
- **Publicación:** el objeto entra en la huella de `RunPublishedTeam` y en `team-changes`. Cambiar solo el objeto de un Pokémon del equipo debe publicar una versión nueva. Si no, el overlay de OBS quedaría desactualizado.
- **Compatibilidad:** los campos nuevos del layout son opcionales y tienen valor por defecto. Un layout guardado sin ellos sigue siendo válido y se ve igual.

## Alternativas descartadas

- **Catálogo completo de PokeAPI (~900 objetos):** incluye objetos que no se pueden equipar, es más pesado para buscar y requiere traducciones que mantener.
- **Texto libre con sprite opcional:** sin validación, con nombres inconsistentes y riesgo de texto arbitrario en el overlay.
- **Icono junto al apodo:** compite por el ancho con los apodos largos, que acabamos de ajustar.
- **Mostrar también el nombre del objeto:** agranda la etiqueta y puede achicar el sprite. Queda fuera por ahora.

## Consecuencias

- Un Pokémon sin objeto no dibuja nada.
- Los objetos no tienen efecto en las reglas del juego ni en Nuzlocke.
- La lista curada hay que mantenerla a mano si aparecen juegos nuevos.
