import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vite'
import solid from 'vite-plugin-solid'

export default defineConfig({
  plugins: [
    // Only the Solid renderer's JSX. The React renderer's is left to esbuild.
    solid({ include: /stream-ui-solid\/src\//, hot: false }),
    // vite-plugin-solid tells esbuild to preserve all JSX, which would leave React's uncompiled.
    { name: 'react-jsx', config: () => ({ esbuild: { jsx: 'automatic', jsxImportSource: 'react' } }) },
    svelte({ configFile: false }),
  ],
  // The stress fixture is a chunk of its own, loaded only when asked for.
  build: { chunkSizeWarningLimit: 800 },
  server: { host: '127.0.0.1', port: 3600, strictPort: true },
  preview: { host: '127.0.0.1', port: 3600, strictPort: true },
})
