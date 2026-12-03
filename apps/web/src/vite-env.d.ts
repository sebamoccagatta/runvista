/// <reference types="vite/client" />

interface ImportMetaEnv {
  /** Origen público de la API (p. ej. https://api.runvista.sebamoccagatta.com). Opcional. */
  readonly VITE_API_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
