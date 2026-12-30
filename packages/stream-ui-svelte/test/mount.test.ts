import { fileURLToPath } from 'node:url'
import { svelte } from '@sveltejs/vite-plugin-svelte'
import { testRendererContract } from '@techstore/stream-ui/test/renderer-contract'

testRendererContract({ root: fileURLToPath(new URL('..', import.meta.url)), plugins: () => [svelte({ configFile: false })] })
