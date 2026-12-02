# TechStore Playground

A monorepo for comparing frontend frameworks (React, Solid, Svelte, Next.js,
Leptos) against the same REST/tRPC/GraphQL backend — plus a set of live,
interactive demos for digging into how each framework actually performs.

## Quick start

```bash
pnpm install
pnpm dev        # web-react + all three APIs
pnpm dev:all    # every app, including web-solid/web-svelte/web-next/web-leptos
```

| App | URL | Notes |
| --- | --- | --- |
| `web-react` | http://localhost:4000 | Main playground — cart strategies, The Lab, Performance Dashboard |
| `web-solid` | http://localhost:4001 | |
| `web-svelte` | http://localhost:4002 | |
| `web-next` | http://localhost:4003 | |
| `web-leptos` | http://localhost:4004 | Rust/WASM, via `trunk serve` |
| `api-rest` | http://localhost:3001 | Express |
| `api-trpc` | http://localhost:3002 | |
| `api-graphql` | http://localhost:3003/graphql | |

Vite requires Node 20.19+ or 22.12+; if `vite` errors with
`crypto.hash is not a function`, switch to a newer Node version.

## Features

**The Gauntlet** (`web-react`, home page) — the same shopping cart
implemented three ways (React Context, Zustand, TanStack Query), switchable
from the header, to compare re-render behavior, persistence, and async
state handling side by side.

**The Lab** (`web-react` → "The Lab") — self-contained, interactive demos:
- **Concurrent Rendering** — time-slicing and interruption in React's
  concurrent mode.
- **External Store (Tearing)** — `useSyncExternalStore` vs. plain
  `useEffect`/`useState` against a fast-changing external source.
- **Paint Breakdown** — reloads a small sandboxed page and plots TTFB, FP,
  FCP, and LCP live on a timeline, outlining the actual DOM element behind
  each metric and flashing whatever moves during a layout shift.
- **Streaming vs. Buffered** — fetches the same data two ways: a real
  chunked HTTP stream that renders items as they arrive, next to a buffered
  response that renders nothing until the whole payload lands.
- **Loading & Memory** — the same "heavy" component loaded eagerly, via
  `React.lazy`/`Suspense`, and via prefetch-on-hover, with a stopwatch per
  strategy and a live JS heap sparkline (Chromium-only).

**Performance Dashboard** (`web-react` → "Dashboard") — aggregates real Web
Vitals (TTFB/FCP/LCP/CLS/FID/DCL/Load) collected from every frontend as
you browse them, charted per framework for comparison.

See [`docs/CHALLENGES.md`](docs/CHALLENGES.md) for the benchmark challenge specs and [`docs/ROADMAP.md`](docs/ROADMAP.md) for what's built, in progress, and
planned next.
