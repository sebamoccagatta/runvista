import { resolveApiBaseUrl } from './api-base-url';

export { resolveApiBaseUrl } from './api-base-url';

/**
 * Origen de la API.
 *
 * - Sin `VITE_API_URL` (desarrollo con el proxy de Vite, o Docker con Caddy) las rutas
 *   quedan relativas: `/api/...` va al mismo origen que la página.
 * - Con `VITE_API_URL` (Netlify -> Northflank) se antepone el origen de la API.
 *
 * Es un valor público que queda dentro del bundle: nunca debe llevar secretos.
 */
const apiBaseUrl = resolveApiBaseUrl(import.meta.env.VITE_API_URL);

/** URL absoluta (o relativa, sin `VITE_API_URL`) para una ruta de la API `/api/...`. */
export function apiUrl(path: string): string {
  if (!path.startsWith('/api/')) {
    throw new Error('API paths must start with /api/');
  }

  return `${apiBaseUrl}${path}`;
}
