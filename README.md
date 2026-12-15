# Runvista

[**Abrir Runvista**](https://runvista.sebamoccagatta.com)

Runvista es una aplicación web para streamers de Pokémon. Te permite registrar tus partidas y mostrar su progreso en OBS sin editar el overlay cada vez que cambia tu equipo.

## Estado

Runvista está disponible en producción. Podés iniciar sesión con Twitch y crear una partida. La carga de datos es manual: la aplicación no lee el juego ni el emulador.

## Qué podés hacer

- Organizar partidas, equipos, capturas, cajas, Pokémon caídos y medallas.
- Registrar evoluciones y objetos equipados.
- Personalizar un overlay y agregarlo a OBS como fuente de navegador. Los cambios visibles del equipo se publican sin volver a copiar la URL.
- Invitar a un colaborador a una partida para que actualice el equipo mientras jugás.

### Validación pendiente

Queda por verificar de punta a punta el flujo colaborativo en producción: invitar a una segunda cuenta de Twitch, cambiar un integrante del equipo y confirmar que tanto el panel como la fuente de navegador de OBS se actualicen sin recargar.

## Stack

- **Frontend:** TypeScript, React, Vite y Tailwind CSS. Desplegado en Netlify.
- **Backend:** Node.js y Fastify. Desplegado en Northflank.
- **Base de datos:** PostgreSQL con Prisma en Neon.
- **Repositorio:** monorepo con pnpm workspaces. CI con GitHub Actions.

## Desarrollo

El repositorio usa Node.js 22 y pnpm 10.34.9. Para instalar dependencias y levantar el frontend y la API en local (con las variables de entorno ya configuradas):

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Los cambios se trabajan en ramas separadas y se revisan por pull request antes de integrarse en `main`.

---

<sub>Created by [Woden](https://www.instagram.com/createdbywoden/)</sub>
