import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

import { resolveApiBaseUrl } from './src/config/api-base-url.ts';

export default defineConfig(({ mode }) => {
  // Un VITE_API_URL inválido corta el build (Netlify) en vez de publicar una SPA que no
  // arranca. Vacío = rutas relativas (proxy de Vite en desarrollo, Caddy en Docker).
  resolveApiBaseUrl(loadEnv(mode, process.cwd(), 'VITE_').VITE_API_URL);

  return {
    plugins: [react(), tailwindcss()],

    server: {
      host: 'localhost',
      port: 5173,
      strictPort: true,

      proxy: {
        '/api': {
          target: 'http://127.0.0.1:3211',
          changeOrigin: true,
        },
      },
    },
  };
});
