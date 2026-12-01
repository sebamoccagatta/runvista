# Headers de seguridad

Runvista tiene dos superficies HTTP con necesidades distintas: la API (JSON y SSE) y la SPA
(HTML, JS, CSS e imágenes, que incluye la página pública del overlay `/obs/:token` y la de
invitación `/invite/:token`).

## API

La API agrega estos headers a todas sus respuestas, incluidos los errores y los rechazos
(`apps/api/src/security/security-headers.ts`):

| Header                       | Valor                                        | Motivo                                                  |
| ---------------------------- | -------------------------------------------- | ------------------------------------------------------- |
| `X-Content-Type-Options`     | `nosniff`                                    | El JSON nunca se interpreta como HTML o script.         |
| `X-Frame-Options`            | `DENY`                                       | Nada de la API se enmarca.                              |
| `Content-Security-Policy`    | `default-src 'none'; frame-ancestors 'none'` | Si una respuesta se abre como documento, no carga nada. |
| `Referrer-Policy`            | `no-referrer`                                | No filtrar rutas con tokens.                            |
| `Cross-Origin-Opener-Policy` | `same-origin`                                | Aislar la ventana de otros orígenes.                    |
| `Cache-Control`              | `no-store` (si la ruta no fija otro)         | Datos privados fuera de cachés compartidas.             |
| `Strict-Transport-Security`  | `max-age=31536000` (solo en producción)      | Evitar que un primer acceso se degrade a HTTP.          |

HSTS no usa `includeSubDomains`: obligaría a todos los subdominios del dominio a usar HTTPS,
y esa decisión corresponde al dominio, no a la API.

Las conexiones SSE escriben sus propios headers al abrir el stream.

## SPA (hosting o reverse proxy)

El repositorio no define cómo se sirve la SPA en producción. Quien la sirva (CDN, hosting
estático o reverse proxy) debe enviar en **todas** sus respuestas:

```text
Content-Security-Policy: default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https://raw.githubusercontent.com data:; connect-src 'self'; font-src 'self'; frame-ancestors 'none'; base-uri 'none'; object-src 'none'; form-action 'self'
Strict-Transport-Security: max-age=31536000
X-Content-Type-Options: nosniff
Referrer-Policy: no-referrer
Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=()
```

Por qué cada valor:

- `img-src` incluye `raw.githubusercontent.com` porque de ahí salen los sprites, las
  Poké Balls y las medallas. Si se agrega otra fuente de imágenes, hay que sumarla acá.
- `connect-src 'self'` asume que la API y la SPA comparten origen (la API vive bajo `/api`).
  Si la API se separa a otro origen, hay que agregarlo.
- `frame-ancestors 'none'` evita el clickjacking sobre acciones como quitar un colaborador o
  revocar un enlace OBS. OBS carga el overlay como página principal, no dentro de un iframe,
  así que no le afecta.
- `Referrer-Policy: no-referrer` evita que los tokens de `/obs/:token` y `/invite/:token`
  viajen en el header `Referer` hacia otros sitios (por ejemplo, al cargar un sprite).
- La aplicación no usa scripts ni `<style>` en línea. React aplica los estilos dinámicos
  por el DOM, lo que la CSP permite sin `'unsafe-inline'`.

Antes de producción, verificar en staging con `curl -I` y revisar la consola del navegador
en la home, el detalle de una partida y un overlay OBS: cualquier recurso bloqueado aparece
como violación de CSP.
