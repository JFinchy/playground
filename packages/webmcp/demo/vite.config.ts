import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  server: { port: 3900, strictPort: true },
  preview: { port: 3900, strictPort: true },
  build: { outDir: '../dist/demo', emptyOutDir: true },
})
