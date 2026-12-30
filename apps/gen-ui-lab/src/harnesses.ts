/**
 * The renderers that are not JavaScript modules over the lab's store. Each has a parser, a store
 * and a replay of its own, in its package's harness, which the lab shows in a frame.
 *
 * Plain data, so that the bench and the Vite config read it too.
 */
export const HARNESSES = {
  leptos: {
    label: 'Leptos',
    port: 3660,
    what: 'a WebAssembly page of its own, which needs Rust and trunk',
    start: 'pnpm --filter @techstore/stream-ui-leptos dev',
    differs: 'it runs in a page of its own, with its own parser, store and replay timer',
  },
  phoenix: {
    label: 'Phoenix',
    port: 3750,
    what: 'a server of its own, which needs Elixir',
    start: 'pnpm --filter @techstore/stream-ui-phoenix dev',
    differs: 'it runs on a server, with its own parser, store and replay timer, and every chunk and input crosses a socket',
  },
} as const

export type HarnessName = keyof typeof HARNESSES

export const isHarness = (name: string): name is HarnessName => Object.hasOwn(HARNESSES, name)

/** Why its numbers must not be set beside the other renderers'. */
export const note = (name: HarnessName) =>
  `Metrics not comparable with the JavaScript renderers’: ${HARNESSES[name].differs}. The lab’s bench does not measure it.`

/** What the bench says instead of measuring, if it is asked for a renderer it must not rank. */
export function refusal(renderers: readonly string[]): string | undefined {
  const refused = renderers.filter(isHarness)
  if (!refused.length) return undefined
  return refused.map((name) => `${name} is not benched. ${note(name)}`).join('\n')
}
