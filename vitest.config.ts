import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

/** Test config: mirror the electron-vite path aliases so unit tests can
 *  import shared/engine/renderer modules the same way the app does. */
export default defineConfig({
  resolve: {
    alias: {
      '@shared': resolve('src/shared'),
      '@engine': resolve('src/engine'),
      '@renderer': resolve('src/renderer')
    }
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx']
  }
})
