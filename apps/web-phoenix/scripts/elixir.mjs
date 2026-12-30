// The pnpm side of this Mix project, as in packages/stream-ui-phoenix: `build` and `check` are
// skipped, loudly, where the tools are missing, so the pnpm gate passes without Elixir. Set
// REQUIRE_ELIXIR=1 (an Elixir CI job should) to fail instead. `test` always fails without them.
// Compiles Elixir only: the assets are `mix assets.build`, which downloads Tailwind and esbuild.
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))

// Turbo passes few variables on, and without a locale Erlang reads file names as Latin-1.
const env = { ...process.env }
env.ELIXIR_ERL_OPTIONS ??= '+fnu'

const succeeds = (command, ...args) => spawnSync(command, args, { cwd: root, env, input: '' }).status === 0

const tools = {
  elixir: () => succeeds('elixir', '--version'),
  mix: () => succeeds('mix', '--version'),
  'Hex (`mix local.hex`)': () => succeeds('mix', 'help', 'hex.info'),
}

function mix(mixEnv, ...args) {
  console.log(`$ MIX_ENV=${mixEnv} mix ${args.join(' ')}`)
  const { status } = spawnSync('mix', args, { cwd: root, env: { ...env, MIX_ENV: mixEnv }, stdio: 'inherit' })
  if (status !== 0) process.exit(status ?? 1)
}

const steps = {
  build: { optional: true, mixEnv: 'dev', args: ['compile', '--warnings-as-errors'] },
  // Also compiles the test support.
  check: { optional: true, mixEnv: 'test', args: ['compile', '--warnings-as-errors'] },
  test: { mixEnv: 'test', args: ['test', '--warnings-as-errors'] },
}

const name = process.argv[2]
const step = steps[name]
if (!step) throw new Error(`usage: elixir.mjs ${Object.keys(steps).join('|')}`)

const missing = Object.keys(tools).find((tool) => !tools[tool]())
if (!missing) {
  // What a fresh checkout needs first. It fails rather than rewrite `mix.lock`.
  mix(step.mixEnv, 'deps.get', '--check-locked')
  mix(step.mixEnv, ...step.args)
} else if (!step.optional || process.env.REQUIRE_ELIXIR) {
  console.error(`web-phoenix ${name}: ${missing} not found`)
  process.exit(1)
} else console.warn(`web-phoenix ${name}: SKIPPED, ${missing} not found. The Elixir code was NOT checked.`)
