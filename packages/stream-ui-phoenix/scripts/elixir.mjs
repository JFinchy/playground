// Every step that needs Elixir, so that the pnpm gate still passes on a machine without it:
// `build`, `check` and `lint` are skipped, loudly, where the tools are missing. Set
// REQUIRE_ELIXIR=1 (an Elixir CI job should) to make a missing tool fail instead. `test` and `dev`
// always fail without them.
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

function run(mixEnv, command, ...args) {
  console.log(`$ ${mixEnv ? `MIX_ENV=${mixEnv} ` : ''}${command} ${args.join(' ')}`)
  const { status } = spawnSync(command, args, {
    cwd: root,
    env: mixEnv ? { ...env, MIX_ENV: mixEnv } : env,
    stdio: 'inherit',
  })
  if (status !== 0) process.exit(status ?? 1)
}

/** What a fresh checkout needs first. It fails rather than rewrite `mix.lock`. */
const fetch = () => run('dev', 'mix', 'deps.get', '--check-locked')
const compile = (mixEnv) => run(mixEnv, 'mix', 'compile', '--warnings-as-errors')

const steps = {
  build: {
    optional: true,
    do: () => {
      fetch()
      compile('dev')
    },
  },
  // Every source there is: the library, the harness and the test support.
  check: {
    optional: true,
    do: () => {
      fetch()
      compile('test')
    },
  },
  lint: {
    optional: true,
    do: () => {
      fetch()
      run('dev', 'mix', 'format', '--check-formatted')
    },
  },
  // For a host that embeds the harness, such as apps/gen-ui-lab's tests: whether it can run here.
  available: { do: () => {} },
  dev: {
    do: () => {
      fetch()
      env.PORT ??= '3750'
      run('dev', 'mix', 'run', 'harness/serve.exs')
    },
  },
  test: {
    do: () => {
      fetch()
      run('test', 'mix', 'test', '--warnings-as-errors')
      compile('test')
      run(undefined, 'pnpm', 'exec', 'tsx', '--test', 'test/parity.test.ts')
      compile('dev')
      run(undefined, 'pnpm', 'exec', 'playwright', 'test')
    },
  },
}

const name = process.argv[2]
const step = steps[name]
if (!step) throw new Error(`usage: elixir.mjs ${Object.keys(steps).join('|')}`)

const missing = Object.keys(tools).find((tool) => !tools[tool]())
if (!missing) step.do()
else if (!step.optional || process.env.REQUIRE_ELIXIR) {
  console.error(`stream-ui-phoenix ${name}: ${missing} not found`)
  process.exit(1)
} else console.warn(`stream-ui-phoenix ${name}: SKIPPED, ${missing} not found. The Elixir code was NOT checked.`)
