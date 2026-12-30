import { fileURLToPath } from 'node:url'
import { testRendererContract } from '@techstore/stream-ui/test/renderer-contract'
import solid from 'vite-plugin-solid'

testRendererContract({ root: fileURLToPath(new URL('..', import.meta.url)), plugins: () => [solid({ hot: false })] })
