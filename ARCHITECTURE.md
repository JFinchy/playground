# Architecture Map (Load On Demand)

## Top-Level Directories (1 line each)
- `apps/`: Frontends (`web-react`, `web-solid`, `web-svelte`, `web-next`, `web-vanilla`, `web-compare`, Rust `web-leptos` & `web-gpui`, Elixir `web-phoenix`), `style-lab`, four APIs (`api-rest`, `api-trpc`, `api-graphql`, `api-grpc`), MCP (`mcp-techstore`, `mcp-dummies`, `mcp-gateway`, `mcp-rag`, `gate-checks`), `a2a-playground` and `gen-ui-lab`.
- `docs/`: Architecture & backlog (`ROADMAP.md`).
- `e2e/`: Playwright parity, contact-sheet, visual regression and benchmark suites; repo-wiring tests; the test groups CI runs (`test-groups.ts`).
- `manual-testing-inbox/`: Human verification queue (`README.md`, `PRIORITIES.md`).
- `packages/`: `db` (Prisma/SQLite), `types`, `devtools`, `stream-ui` and its renderers (`-react`, `-vanilla`, `-leptos`) and AG-UI transport (`-agui`), `adaptive-ui`, `webmcp`.
- `vendor/`: `gate`, installed from tarballs (not on npm).

## Load-Bearing Boundaries
- Keep `"noEmit": true` in TS apps bundled by Vite; `web-leptos` and `web-gpui` build via Cargo/Trunk outside the JS Turbo CI filter.

## Experiment and Test Boundaries
- `packages/stream-ui` is the renderer contract: renderers and transports depend on it, never on each other's internals. Stream content is data and is never executed.
- `mcp-gateway`, `mcp-rag`, `mcp-techstore` and `mcp-dummies` are separate processes that meet only over MCP.
- Tests listen on fixed, partly overlapping ports, so `pnpm test:*` runs one package at a time. A package's `test` script is picked up by CI on its own: `Cargo.toml` or `mix.exs` puts it in the native job, a Playwright dependency in the Chromium job, otherwise the Node job.
