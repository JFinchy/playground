import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createManualClock, createStreamUi, type ManualClock, type Recording, type StreamUi, type UiNode } from '@techstore/stream-ui'
import { createAgUiServer, type AgUiServer, type AgUiServerOptions } from '../src/server'

const resolve = createRequire(import.meta.url).resolve

export const FIXTURE_NAMES = ['product-advisor', 'sales-dashboard', 'messy', 'stress-catalog'] as const

export const fixture = (name: string): Recording =>
  JSON.parse(readFileSync(resolve(`@techstore/stream-ui/fixtures/${name}.json`), 'utf8')) as Recording

export const textOf = (recording: Recording) => recording.chunks.map((chunk) => chunk.data).join('')

/** The reference result: the same bytes parsed with no transport in between. */
export function direct(...chunks: string[]): StreamUi {
  const ui = createStreamUi()
  for (const chunk of chunks) ui.push(chunk)
  ui.end()
  return ui
}

/** Everything a renderer or a test can see of a stream. The revision counts commits, so it may differ. */
export function view(ui: StreamUi) {
  const { status, screenId, root, diagnostics } = ui.getSnapshot()
  return { status, screenId, root, diagnostics }
}

export function find(node: UiNode, matches: (node: UiNode) => boolean): UiNode | undefined {
  if (matches(node)) return node
  for (const child of node.children) {
    const found = find(child, matches)
    if (found) return found
  }
  return undefined
}

/** Tests use ports 3800-3849. Take the first free one from a random start. */
export async function onFreePort<T>(listen: (port: number) => Promise<T>): Promise<T> {
  const start = Math.floor(Math.random() * 50)
  for (let i = 0; ; i++) {
    try {
      return await listen(3800 + ((start + i) % 50))
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE' || i === 49) throw error
    }
  }
}

export const startServer = (options: Omit<AgUiServerOptions, 'port'> = {}): Promise<AgUiServer> =>
  onFreePort((port) => createAgUiServer({ speed: Infinity, ...options, port }))

/** A manual clock that also says how many timers are waiting. */
export function trackedClock(): ManualClock & { pending(): number } {
  const clock = createManualClock()
  const waiting = new Set<unknown>()
  return {
    ...clock,
    setTimeout(callback, ms) {
      const handle: unknown = clock.setTimeout(() => {
        waiting.delete(handle)
        callback()
      }, ms)
      waiting.add(handle)
      return handle
    },
    clearTimeout(handle) {
      waiting.delete(handle)
      clock.clearTimeout(handle)
    },
    pending: () => waiting.size,
  }
}

/** Wait for something that arrives over a socket. */
export async function until(condition: () => boolean, what: string, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > deadline) throw new Error(`timed out waiting for ${what}`)
    await new Promise((done) => setTimeout(done, 5))
  }
}
