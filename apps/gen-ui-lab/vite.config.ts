import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'
import solid from 'vite-plugin-solid'
import { HARNESSES } from './src/harnesses'

export default defineConfig({
  plugins: [
    // Only the Solid renderer's JSX. The React renderer's is left to esbuild.
    solid({ include: /stream-ui-solid\/src\//, hot: false }),
    // vite-plugin-solid tells esbuild to preserve all JSX, which would leave React's uncompiled.
    { name: 'react-jsx', config: () => ({ esbuild: { jsx: 'automatic', jsxImportSource: 'react' } }) },
    svelte({ configFile: false }),
  ],
  // Where the Leptos and Phoenix harnesses listen. The tests move them off the dev ports.
  define: {
    __HARNESS_PORTS__: JSON.stringify({
      leptos: Number(process.env.LEPTOS_HARNESS_PORT) || HARNESSES.leptos.port,
      phoenix: Number(process.env.PHOENIX_HARNESS_PORT) || HARNESSES.phoenix.port,
    }),
  },
  // The stress fixture is a chunk of its own, loaded only when asked for.
  build: { chunkSizeWarningLimit: 800 },
  server: { host: '127.0.0.1', port: 3600, strictPort: true },
  preview: { host: '127.0.0.1', port: 3600, strictPort: true },
})
