// Every step that needs Rust, so that the pnpm gate still passes on a machine without it:
// `build`, `check` and `lint` are skipped, loudly, where the tools are missing. Set
// REQUIRE_RUST=1 (a Rust CI job should) to make a missing tool fail instead. `test` and `dev`
// always fail without them.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const WASM = 'wasm32-unknown-unknown'

/** trunk 0.20 reads NO_COLOR as its own `--no-color` flag and rejects `1`. */
const env = { ...process.env }
delete env.NO_COLOR

function succeeds(command, ...args) {
  const run = spawnSync(command, args, { cwd: root, env, encoding: 'utf8' })
  return run.status === 0 ? run.stdout.trim() : undefined
}

const tools = {
  cargo: () => succeeds('cargo', '--version'),
  [`the ${WASM} target`]: () => {
    const libdir = succeeds('rustc', '--print', 'target-libdir', '--target', WASM)
    return libdir && existsSync(libdir)
  },
  trunk: () => succeeds('trunk', '--version'),
}

function run(command, ...args) {
  console.log(`$ ${command} ${args.join(' ')}`)
  const { status } = spawnSync(command, args, { cwd: root, env, stdio: 'inherit' })
  if (status !== 0) process.exit(status ?? 1)
}

const steps = {
  build: { needs: ['cargo', `the ${WASM} target`, 'trunk'], optional: true, do: () => run('trunk', 'build', '--release') },
  check: {
    needs: ['cargo', `the ${WASM} target`],
    optional: true,
    do: () => run('cargo', 'check', '--locked', '--target', WASM),
  },
  lint: {
    needs: ['cargo', `the ${WASM} target`],
    optional: true,
    do: () => {
      run('cargo', 'fmt', '--check')
      run('cargo', 'clippy', '--locked', '--all-targets', '--', '-D', 'warnings')
      run('cargo', 'clippy', '--locked', '--target', WASM, '--', '-D', 'warnings')
    },
  },
  dev: { needs: ['cargo', `the ${WASM} target`, 'trunk'], do: () => run('trunk', 'serve', '--port', process.env.PORT ?? '3660') },
  // For a host that embeds the harness, such as apps/gen-ui-lab's tests: whether it can be built
  // here, and a build served as it is, with no watcher.
  available: { needs: ['cargo', `the ${WASM} target`, 'trunk'], do: () => {} },
  serve: {
    needs: ['cargo', `the ${WASM} target`, 'trunk'],
    do: () => {
      // trunk makes the last directory of `--dist` only, and on a fresh checkout there is no target/.
      mkdirSync(new URL('../target', import.meta.url), { recursive: true })
      run('trunk', 'build', '--dist', 'target/harness')
      run(process.execPath, 'scripts/serve.mjs', 'target/harness', process.env.PORT ?? '3660')
    },
  },
  test: {
    needs: ['cargo', `the ${WASM} target`, 'trunk'],
    do: () => {
      run('cargo', 'test', '--locked')
      run('pnpm', 'exec', 'tsx', '--test', 'test/parity.test.ts')
      run('trunk', 'build', '--dist', 'target/harness')
      run('pnpm', 'exec', 'playwright', 'test')
      // Again on what ships: Leptos marks up a release build differently.
      run('trunk', 'build', '--release')
      env.HARNESS_DIR = 'dist'
      run('pnpm', 'exec', 'playwright', 'test')
    },
  },
}

const name = process.argv[2]
const step = steps[name]
if (!step) throw new Error(`usage: rust.mjs ${Object.keys(steps).join('|')}`)

const missing = step.needs.filter((tool) => !tools[tool]())
if (missing.length === 0) step.do()
else {
  const why = `${missing.join(' and ')} not found`
  if (!step.optional || process.env.REQUIRE_RUST) {
    console.error(`stream-ui-leptos ${name}: ${why}`)
    process.exit(1)
  }
  console.warn(`stream-ui-leptos ${name}: SKIPPED, ${why}. The Rust code was NOT checked.`)
}
