import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: [
      'apps/**/*.{test,spec}.{ts,tsx}',
      'packages/**/*.{test,spec}.{ts,tsx}',
      'scripts/**/*.test.mjs',
    ],
    exclude: ['**/node_modules/**', '**/dist/**', '**/build/**'],
    environment: 'node',
    clearMocks: true,
    // Desde Vitest 4, restoreMocks solo restaura los vi.spyOn. mockReset devuelve los vi.fn()
    // a su implementación original para que no pase de un test al siguiente.
    mockReset: true,
    restoreMocks: true,
  },
});
