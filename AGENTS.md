# TechStore Playground Agent Instructions (Keep Strictly <100 Lines)

## Commands (Toolchain from `mise.toml`: Node 24, pnpm 10.28)
- **CI green gate:** `pnpm turbo run build lint typecheck --filter='!web-leptos' --filter='!web-gpui'`
- **Rust apps (checked separately):** `web-leptos`: `cargo check --target wasm32-unknown-unknown` (CI) / `trunk build`; `web-gpui`: Rust `1.100.0` via `rust-toolchain.toml` (not in `e2e/apps.ts`; canvas-rendered)
- **UI & visual checks:** `pnpm dev:all` -> inspect live; `pnpm contact-sheet` tiles every app; `pnpm parity` / `pnpm --filter e2e ...`

## Project Invariants
- Start with `README.md`; roadmap/backlog in `docs/ROADMAP.md`. Bump tool versions in `mise.toml` (agreeing with `engines.node`), never in workflow files.
- Pin dependencies to real version ranges — **never** use `"latest"`.
- Any app running `tsc` before its bundler MUST set `"noEmit": true` (otherwise emitted `.js`/`.jsx` shadows `.tsx` in Vite).
- **Manual testing inbox:** Unexercised completed work adds a detail file to `manual-testing-inbox/` and a line in `PRIORITIES.md` (never check off human boxes).

## Backlog, Workflow & Boundaries
**IMPORTANT**: before you do anything else, run `beans prime` and heed its output. Load `ARCHITECTURE.md` and `DECISIONS.md` on demand.
1. `grill-me` -> `DECISIONS.md` + non-overlapping `.beans/` tickets; 1 ticket/worktree + `./init.sh`; `tdd` + `diagnosing-bugs` + write-back & exit-0 gate; `handoff` / `resume-handoff` / `chf` (never commit `HANDOFF.md`).
2. **Never do:** Push to `main`, force-push, destructive `rm -rf`, or read real `.env` files. Audit `.agents/skills/` before running unfamiliar skills.

## Trapdoors
<!-- Grow strictly from observed recurring agent mistakes -->
