# Visión de Runvista

Estado: dirección aprobada el 2026-12-27. El alcance concreto de la próxima versión está en [MVP Pokémon](pokemon-mvp.md).

## Qué es

Runvista es una plataforma para que creadores de contenido gestionen sus partidas y desafíos desde un único lugar, incluida su representación visual en OBS.

El streamer registra lo que pasa en su partida una sola vez. Runvista lo organiza, lo conserva y lo muestra en la transmisión.

## Para quién

- **Propietario:** la persona que juega y transmite. Controla toda la partida.
- **Colaborador:** alguien de confianza, por ejemplo un moderador, que ayuda a mantener los datos al día mientras el propietario juega.
- **Audiencia:** ve los overlays en la transmisión. No usa Runvista directamente.

## Qué no es

Runvista no reemplaza a OBS, Twitch, StreamElements ni a otras herramientas generales de streaming. Tampoco es:

- un editor gráfico universal;
- un emulador, ni una herramienta que lea la memoria del juego;
- un árbitro: no puede saber qué ocurrió dentro del videojuego si nadie lo registra.

## Principios de producto

1. **Una sola carga.** Un dato se registra una vez y aparece en la gestión, el historial, las estadísticas y los overlays.
2. **Las reglas acompañan, no bloquean.** Runvista avisa cuando una acción contradice una regla del desafío. La decisión es de quien juega.
3. **La historia no se inventa.** Un dato desconocido se muestra como desconocido, nunca como cero. Corregir un error no crea un acontecimiento.
4. **La transmisión es sagrada.** Ningún cambio puede dejar en blanco un overlay que está en uso.
5. **Lo privado queda privado.** Un overlay público contiene solo lo que se dibuja.
6. **Identidad propia.** Runvista se siente como una aventura, no como un panel de administración genérico. Ver [identidad visual](../decisions/0004-identidad-visual.md).

## Videojuegos

Pokémon es el único videojuego del MVP.

Se evitan decisiones que cierren la puerta a otros, pero no se construyen abstracciones, sistemas de plugins ni infraestructura para juegos que todavía no existen en el producto. En la práctica:

- lo específico de Pokémon vive en `packages/pokemon` y en los módulos `run-pokemon` y `run-badges`;
- partidas, permisos, historial y ciclo de vida no dependen de conceptos de Pokémon más de lo necesario;
- cuando haya un segundo juego se decidirá qué generalizar, con dos casos reales a la vista.

## Límites actuales de la plataforma

- Las partidas son individuales. La colaboración es asistencia al propietario, no una modalidad multijugador.
- La API corre en una sola instancia ([ADR 0005](../decisions/0005-limites-de-abuso-y-disponibilidad.md) y [0007](../decisions/0007-despliegue-distribuido.md)).
- El despliegue busca un costo mensual nulo, así que el consumo de base de datos es una restricción de diseño.
- No hay un entorno de staging en la nube. Los cambios se validan en local y en GitHub Actions antes de llegar a producción.

## Documentos relacionados

| Documento                                                                | Contenido                                                    |
| ------------------------------------------------------------------------ | ------------------------------------------------------------ |
| [MVP Pokémon](pokemon-mvp.md)                                            | Comportamiento, permisos y decisiones aprobadas              |
| [Arquitectura del MVP](../architecture/pokemon-mvp.md)                   | Análisis del código, diseño técnico y detalles por resolver  |
| [Plan de lanzamiento](mvp-release-plan.md)                               | Bloques, pruebas locales y en CI, lanzamiento y recuperación |
| [Auditoría](current-state-audit.md) y [deuda técnica](technical-debt.md) | Estado previo al MVP y problemas conocidos                   |
