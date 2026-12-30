# Architecture Map (Load On Demand)

## Top-Level Directories (1 line each)
- `apps/`: Six frontends (`web-react`, `web-solid`, `web-svelte`, `web-next`, `web-vanilla`, `web-compare`, plus Rust `web-leptos` & `web-gpui`) and three APIs (`api-rest`, `api-trpc`, `api-graphql`) + `mcp-techstore`.
- `docs/`: Architecture & backlog (`ROADMAP.md`).
- `e2e/`: Playwright parity, contact-sheet, visual regression, and benchmark suites.
- `manual-testing-inbox/`: Human verification queue (`README.md`, `PRIORITIES.md`).
- `packages/`: Shared workspace libraries including Prisma/SQLite package.

## Load-Bearing Boundaries
- Keep `"noEmit": true` in TS apps bundled by Vite; `web-leptos` and `web-gpui` build via Cargo/Trunk outside the JS Turbo CI filter.
