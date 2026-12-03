/**
 * Valida `VITE_API_URL` y devuelve el origen de la API, o `''` si no está configurado.
 *
 * Sin dependencias de Vite ni del navegador: lo usan la app y `vite.config.ts`, que
 * rechaza un valor inválido en el build en vez de publicar una página que no arranca.
 */
export function resolveApiBaseUrl(raw: string | undefined): string {
  const value = raw?.trim();

  if (!value) {
    return '';
  }

  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error('VITE_API_URL must be a valid URL');
  }

  const isLocalhost = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLocalhost)) {
    throw new Error('VITE_API_URL must use HTTPS (HTTP only for localhost)');
  }

  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    (url.pathname !== '/' && url.pathname !== '')
  ) {
    throw new Error('VITE_API_URL must be an origin, without path, query or credentials');
  }

  return url.origin;
}
