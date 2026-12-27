# 0005. Límites de abuso y disponibilidad

- **Estado:** aceptada
- **Fecha:** 2026-11-30

## Contexto

La auditoría de seguridad previa a producción ([SECURITY_AUDIT.md](../../SECURITY_AUDIT.md)) encontró que la autorización y la validación de entradas son correctas, pero que la disponibilidad dependía de topes globales sin ningún aislamiento entre personas:

- Un anónimo podía impedir todos los inicios de sesión: cada llamada a `/api/auth/twitch/login` guardaba un `state` en memoria, con un tope de 1000.
- Una sola cuenta podía llenar el cupo de 500 conexiones en vivo y dejar sin overlays a todos los streamers.
- No había rate limiting ni cuotas por usuario.

## Decisión

**`state` de OAuth sin estado pendiente en el servidor.** El valor pendiente viaja en la cookie firmada del navegador, junto con su fecha de emisión (`<state>.<ms>`). El servidor valida firma, coincidencia y vencimiento de 10 minutos. Solo recuerda los `state` ya **consumidos**, con tope de 10 000, para rechazar un callback repetido. Un anónimo no puede llenar ese registro, porque consumir un `state` exige una cookie firmada y completar el flujo.

**Rate limiting por IP, implementado a mano.** Ventana fija de un minuto con una regla por tipo de ruta (login, invitaciones, apertura de canales en vivo, datos públicos de OBS, escrituras y el resto). Se decide con el patrón de ruta ya resuelto por Fastify, no con la URL cruda, para que una ruta codificada no cambie de regla. Se implementó sin dependencias nuevas, siguiendo la regla del proyecto de no sumar paquetes sin necesidad.

**`TRUST_PROXY` obligatorio en producción.** Declara cuántos proxies de confianza hay delante de la API (`0` si no hay ninguno). Es obligatorio para que no quede un valor equivocado por omisión: si se declara de menos, todos comparten un contador; si se declara de más, un cliente puede falsificar su IP. Fastify ignora `trustProxy` cuando es un número, así que se traduce a la forma de función `(dirección, salto) => salto < N`.

**Topes de conexión por actor** en los canales en vivo, además de los globales: 30 por IP, 5 por overlay de OBS y 10 por usuario en el canal de miembros. Responden `429` con `Retry-After`.

**Cuotas por usuario:** 25 partidas como dueño, 10 overlays por partida y 500 Pokémon por partida. Responden `409 QUOTA_EXCEEDED` con el recurso y el límite.

## Alternativas descartadas

- **`@fastify/rate-limit`:** resuelve lo mismo y es la opción habitual, pero suma una dependencia. Se puede reemplazar sin cambiar la interfaz si se prefiere; la lógica propia es pequeña y está cubierta por tests.
- **Mover el `state` a la base de datos o a Redis:** agrega infraestructura y una escritura por cada login anónimo, que es justo lo que se quería evitar.
- **Subir el tope de 1000 `state`:** solo posterga el problema.
- **Cuotas exactas con bloqueo de filas:** requieren SQL crudo o aislamiento serializable en cada creación. Para un freno al abuso no vale el costo.

## Consecuencias

- Los inicios de sesión ya no se pueden bloquear llamando al login, y un callback repetido sigue rechazado.
- Quien tenga muchas IPs distintas conserva como única barrera el tope global de 500 conexiones. Una defensa distribuida (CDN, WAF) corresponde a la infraestructura.
- El cupo de partidas por usuario puede superarse por muy poco con solicitudes simultáneas. Los topes por partida son exactos desde el [candado por partida](0009-candado-por-partida.md).
- El rate limiting, los cupos de conexión y el bus de eventos siguen en memoria de una única instancia (AUD-08): para escalar habría que moverlos a un almacén compartido.
- Hay que definir `TRUST_PROXY` en el entorno de producción; sin él la API no arranca. Conviene agregarlo a `apps/api/.env.example`.
- La web muestra mensajes propios para `QUOTA_EXCEEDED` y para `429`.
