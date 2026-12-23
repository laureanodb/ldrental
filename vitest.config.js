import { defineConfig } from 'vitest/config';

// Tests automáticos: corren antes de cada publicación (npm test) y en GitHub.
export default defineConfig({
  define: { __VERSION__: JSON.stringify('test') },
  // setup-sin-red: ningún test puede conectarse a internet ni a un Supabase real.
  test: { environment: 'happy-dom', include: ['tests/**/*.test.js'], setupFiles: ['tests/setup-sin-red.js'] },
});
