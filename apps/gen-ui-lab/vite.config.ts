import { defineConfig } from 'vite'

export default defineConfig({
  // The stress fixture is a chunk of its own, loaded only when asked for.
  build: { chunkSizeWarningLimit: 800 },
  server: { host: '127.0.0.1', port: 3600, strictPort: true },
  preview: { host: '127.0.0.1', port: 3600, strictPort: true },
})
