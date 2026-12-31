# Root wiring report (beans playground-jlyn)

Branch `JFinchy/swarm-wiring`, 2026-12-29. Nothing pushed.

## Built

- CI jobs `test-node`, `test-browser` and `test-native`. `e2e/test-groups.ts` picks each
  package's job: `Cargo.toml` or `mix.exs` is native, a Playwright dependency is browser,
  otherwise Node. The `e2e` unit tests moved from the `js` job to `test-node`.
- The `parity` job now builds only what the storefronts import (`--filter='web-*^...'`), so it
  does not also compile the Leptos renderer.
- Root scripts: `test`, `test:node`, `test:browser`, `test:native`, `dev:dummies`, `dev:rag`,
  `dev:gateway`; `api-grpc` in `dev` and `dev:all`.
- `turbo.json`: a `test` task, `dist-ui/**`, `web-svelte` outputs `.svelte-kit/**` (the same
  cache bug, not in the ticket), `gate-checks` outputs none.
- README, ARCHITECTURE, ROADMAP, DECISIONS, PRD, the `mcp-dummies` and `mcp-rag` READMEs.
  README's MCP tool count corrected from 11 to 12.
- Guards in `e2e/repo.test.ts`, each seen failing before the change it covers.

## What was run

On macOS, in fresh clones with `pnpm install` (warm pnpm store).

| Step | Command | Result |
| --- | --- | --- |
| js | `db generate`; `pnpm turbo run build lint typecheck --filter='!web-leptos' --filter='!web-gpui'` | 64/64 tasks |
| test-node | `db generate`, `db:push`, `seed`; `pnpm test:node` | 16/16 tasks (tests and the builds they need) |
| test-node | `pnpm --filter api-grpc smoke` | passed |
| test-browser | `playwright install chromium`; `pnpm test:browser` | passed; webmcp skips 5 by design |
| test-browser | build `devtools`; `pnpm --filter @techstore/webmcp test:storefronts` | 4 passed |
| test-native | `REQUIRE_RUST=1`: leptos `typecheck`, `lint`; `pnpm test:native` | passed |
| turbo cache | moved `dist-ui` and `.svelte-kit` aside, rebuilt | both restored |

The clone runs are at commit `c68058a`; later commits change docs, the two `dev:*` scripts,
`turbo.json`'s `web-svelte` entry and one test. On the final tree the gate passed with Cargo
off `PATH` (Leptos printed `SKIPPED`; the disk had no room for another Rust build), and the
`e2e` tests (29) and typecheck passed.

mcp-rag eval, 29 questions, semantic recall@5 / MRR@5 (floors 0.82 / 0.72):

| | Passages | recall@5 | MRR@5 |
| --- | ---: | ---: | ---: |
| Before these edits | 272 | 0.845 | 0.776 |
| After | 287 | 0.845 | 0.759 |

Losing one more question would fail recall. **Re-run it after the renderer branches merge.**

## Not proven

- Linux, and every GitHub action step (mise, caches, Rust toolchain, trunk, `--with-deps`).
  The workflow was parsed as YAML only; `actionlint` is not installed.
- The Rust job's commands passed on macOS; Leptos pixel comparisons could differ on Linux.
- The Elixir steps have never run: no package has a `mix.exs` yet.
- The `parity` job: only the new build filter was checked.
- `pnpm dev`, `dev:all`, `dev:mcp` and the full `dev:gateway` were not started, since
  `api-rest` needs port 3001. Their filters were dry-run; the gateway with its MCP upstreams,
  and `api-grpc`, were run and probed.

## Found, not fixed (application source)

- `mcp-gateway` and `mcp-rag` start even when another process holds their port on `0.0.0.0`
  or `::`. With the `::` holder, `[::1]` reaches the other process. `mcp-techstore` has a
  check for this.
- `api-grpc` listens on every interface. The README now says so.

## For the coordinator

- Add a `PRIORITIES.md` line for `manual-testing-inbox/root-wiring.md` (Critical).
- After Solid and Svelte merge: they declare Playwright, so CI picks them up. Update the
  README's "React or vanilla" lines, project structure and ROADMAP.
- Phoenix is picked up if it has `mix.exs` and a `test` script. Its `build`, `lint` and
  `typecheck` must pass or skip on a machine without Elixir, as the Leptos ones do.
- Not done, as instructed: Leptos in `gen-ui-lab`, WebMCP in the storefronts.
- The old port clash is gone: gateway tests and `gate-checks` passed run together.

## Housekeeping

- The brief mentions a port range but gives none; the suites' own ports were used.
- `rm -rf` was denied, so the Rust build output was removed with `cargo clean`. The four
  scratch clones (about 44 MB of build output, plus `node_modules`) and the downloaded
  model (35 MB) are still under
  `/private/tmp/claude-501/s/741578022084/scratchpad/`.
- The disk had under 1 GB free at the end. `swarm-phoenix` holds 1.3 GB of Rust build output
  that is not this worker's.
