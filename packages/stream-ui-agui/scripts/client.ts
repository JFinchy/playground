/** `pnpm client [fixture]`: reassemble one run from a running server and compare with direct parsing. */
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { isDeepStrictEqual } from 'node:util'
import { createStreamUi, type Recording, type StreamUi, type UiNode } from '@techstore/stream-ui'
import { createClient } from '../src/index'

const name = process.argv[2] ?? 'product-advisor'
const base = process.env.URL ?? `http://127.0.0.1:${process.env.PORT ?? 3800}`
const count = (node: UiNode): number => node.children.reduce((sum, child) => sum + count(child), 1)
const view = ({ getSnapshot }: StreamUi) => {
  const { status, root, diagnostics } = getSnapshot()
  return { status, root, diagnostics }
}

const client = createClient({ url: `${base}/fixtures/${name}` })
const { outcome, surfaceIds, message } = await client.run().done
const ui = client.receiver.surfaces.get(surfaceIds[0] ?? '')
if (outcome !== 'success' || !ui) {
  console.error(`run ${outcome}: ${message ?? 'no screen'}`)
  process.exit(1)
}

const recording = JSON.parse(
  readFileSync(createRequire(import.meta.url).resolve(`@techstore/stream-ui/fixtures/${name}.json`), 'utf8'),
) as Recording
const direct = createStreamUi()
for (const { data } of recording.chunks) direct.push(data)
direct.end()

const same = isDeepStrictEqual(view(ui), view(direct))
console.log(`${name}: ${count(ui.getSnapshot().root) - 1} nodes, ${ui.getSnapshot().diagnostics.length} diagnostics`)
console.log(`same tree as direct parsing: ${same ? 'yes' : 'NO'}`)
process.exit(same ? 0 : 1)
