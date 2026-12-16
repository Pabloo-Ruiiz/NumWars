import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  devtools: {
    // Remove this `apply` property to enable devtools for build as well
    apply: 'serve',
  },
  test: {
    include: ['tests/**/*.test.js'],
    // Reutiliza los workers entre ficheros de test (más rápido). Los tests que
    // sustituyen globales (fetch, WebSocket, localStorage) los restauran ellos mismos.
    isolate: false,
    coverage: {
      provider: 'v8',
      // Solo se mide la lógica del juego y la comunicación con Supabase.
      include: ['src/game/**/*.js', 'src/api/**/*.js'],
      reporter: ['text', 'html'],
      // Si no se llega al 100% en cualquiera de las métricas, `npm run coverage` falla.
      thresholds: {
        lines: 100,
        branches: 100,
        functions: 100,
        statements: 100,
      },
    },
  },
})
