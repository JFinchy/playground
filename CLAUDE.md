# TechStore Playground

Turborepo monorepo (pnpm 10, Node 24): six frontends, three APIs, one Prisma/SQLite
package. Start with `README.md`; the plan and backlog are in `docs/ROADMAP.md`.

## Checks

- `pnpm turbo run build lint typecheck --filter='!web-leptos' --filter='!web-gpui'`: must stay
  green. CI runs the same on every PR. The two Rust apps are checked separately:
- `web-leptos`: `cargo check --target wasm32-unknown-unknown` (CI), `trunk build` locally.
- `web-gpui`: the same, on Rust 1.100.0 from its `rust-toolchain.toml` (GPUI 0.3 needs newer std
  APIs). Its `trunk build --release` takes minutes; it is not in `e2e/apps.ts`, because parity and
  the bench need a DOM and GPUI draws to a canvas (#25).
- After any UI change, run the stack (`pnpm dev:all`) and look at it; `pnpm contact-sheet`
  tiles every app.

## Conventions

- Toolchain comes from `mise.toml` (Node 24, pnpm 10.28); CI uses it too. Bump versions
  there, never in the workflow. `engines.node` in `package.json` must agree.
- Pin dependencies to real version ranges. Never use `"latest"`: it silently re-resolves
  and has broken builds here (duplicate React, TS 7 vs `typescript-eslint`).
- Any app that runs `tsc` before its bundler needs `"noEmit": true`, or emitted `.js`/`.jsx`
  lands next to the sources and Vite resolves it ahead of the `.tsx`.
- Work that's done but not yet manually exercised goes in `manual-testing-inbox/`: add a
  detail file and a line in `PRIORITIES.md`. See its README.
