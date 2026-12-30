# Project Roadmap: TechStore Playground

## Phase 1: Foundation (Monorepo Setup)
- [x] **Init:** Initialize Turborepo with `pnpm`.
- [x] **Shared Libs:**
    -   `packages/db`: Setup Prisma with SQLite. Define `Product`, `Cart`, `Order` models.
    -   `packages/types`: Define Zod schemas for shared validation.
    -   `packages/ui`: Basic shared tokens (optional, keeping styling mostly app-specific).

## Phase 2: Backend Implementation (The API Layer)
- [x] **REST API (`apps/api-rest`):**
    -   Implement CRUD for Products/Cart.
    -   Generate OpenAPI spec.
- [x] **tRPC API (`apps/api-trpc`):**
    -   Implement same routers.
    -   Export AppRouter type for consumers.
- [x] **GraphQL API (`apps/api-graphql`):**
    -   Define Schema (Pothos).
    -   Implement Resolvers.
- [ ] **Seeding:** Create a robust seed script to populate the DB with 100+ mock products.
- [x] **gRPC / Connect-RPC API (`apps/api-grpc`, 2026-12-29):** Connect-RPC on port 3004, speaking Connect, gRPC and gRPC-Web; `ListProducts`, `GetProduct`, `AddToCart`, `SubmitTelemetry` and a simulated price stream over SQLite/Prisma. No frontend calls it.
- [x] **Compare gRPC with the other APIs (2026-12-30):** a `compare_backends`-style latency, payload size and agreement check.

## Phase 3: The Core Frontend (React Playground)
- [x] **Scaffold:** Vite + React + Tailwind.
- [x] **The Adapter:** Create `useApi` hook that abstracts the backend client.
- [x] **Feature: Product Feed:**
    -   Implement Infinite Scroll (Simulated via basic list for now).
    -   [ ] Implement Filter/Sort.
- [x] **Feature: Shopping Cart:**
    -   Impl: Context Version.
    -   Impl: Zustand Version.
    -   Impl: TanStack Query Version.
- [x] **The Lab:**
    -   Create "Concurrent Mode" demo page.
    -   Create "External Store" demo page.
- [x] **The Gauntlet (Advanced State):**
    -   Persistence (LocalStorage).
    -   Promo Codes (Async).
    -   Checkout Timer (Performance/Re-render test).
    -   Optimistic Updates.

## Phase 4: Comparative Frontends (Feature Parity)
The goal is to implement "The Gauntlet" features in other frameworks to compare performance and DX.

### SolidJS App (`apps/web-solid`)
- [x] **Routing:** `/product/:id` detail page (real API data, 2026-12-10).
- [ ] **State:** Implement Cart Store with Signals/Store.
- [ ] **The Gauntlet:**
    -   **Timer/Header:** Demonstrate how Signals update the DOM *without* re-rendering the component (vs React).
    -   **Persistence:** `createEffect` sync.
    -   **Resources:** Async promo code validation.

### Next.js App (`apps/web-next`)
- [x] **Routing:** `/product/[id]` Server Component (fetches from api-rest, 2026-12-10).
- [ ] **State:**
    -   **Server Actions:** Handle Cart/Promo logic on the server? Or keep client-side for comparison? (Likely mix: Server Action for Promo validation).
    -   **Optimistic UI:** Use `useOptimistic` hook for "Add to Cart".
- [ ] **The Gauntlet:**
    -   Compare `useOptimistic` vs TanStack Query.

### SvelteKit App (`apps/web-svelte`)
- [x] **Routing:** `/product/[id]` route (`+page.ts` load from api-rest, 2026-12-10).
- [ ] **State:** Use Svelte Stores (or Runes if upgrading to Svelte 5).
- [ ] **The Gauntlet:**
    -   **Derived Stores:** Implement "Cart Count" and "Total" as derived stores.
    -   **Auto-subscription:** Show how Svelte handles store subscriptions automatically (`$store`).
    -   **Timer:** Demonstrate performance.

### Leptos App (`apps/web-leptos`)
- [x] **Builds again** (2026-12-08): dropped the stale `wasm-bindgen =0.2.92` pin that held `web-sys` below what `server_fn` needs, and fixed the app's own compile errors (`Eq` derived on `f64`, missing `gloo-timers` `futures` feature, `<Show>` conditions the `view!` macro mis-parsed).
- [x] **Real data (2026-12-09):** `src/api.rs` fetches `api-rest` with `gloo-net` (it returned three hardcoded products after a 500ms sleep), with a loading and error state like the other apps.
- [x] **Build-time Tailwind (2026-12-09):** replaced the Tailwind 3 Play CDN, which compiled CSS in the browser before first paint, with trunk's `tailwind-css` asset (Tailwind 4.3.5, pinned in `Trunk.toml`). Together with real data, production LCP went from 1,548 ms to 84 ms.

### Phoenix App (`apps/web-phoenix`)
- [x] **Scaffold:** Phoenix 1.8 + LiveView 1.2, Ecto mapped onto the existing Prisma SQLite file (no migration — schemas point at the `Product` table with its camelCase columns).
- [x] **Routing:** `/`, `/product/:id`, `/lab`.
- [x] **State:** Cart lives in the LiveView process. No client store, no localStorage.
- [x] **The Gauntlet:**
    -   Checkout timer via `Process.send_after` — ticks without re-rendering the page.
    -   Promo codes via an async `Task` messaging back into the LiveView.
    -   `/lab` demonstrates LiveView Streams and documents the diff-vs-re-render contrast against React Context.
- [x] **Stable ids on the cart drawer (2026-12-10):** the drawer, its items, timer and backdrop have `id`s, so opening it is one class change and a plain backdrop insert (LiveView's patcher used to reuse an id-less `<div>` as the backdrop, stripping four children).
- [x] **Phoenix's mutations per Add, 33 → 28 (2026-12-10):** the drawer's timer row, item list, empty message and promo box are always rendered and hidden with a class instead of `:if`, so the first item no longer makes the patcher re-match every row after the timer. What is left is 15 of LiveView's own loading bookkeeping on the clicked button (every LiveView click) and 13 for the cart, in line with the other apps.
- [x] **One LiveView for shop and product page (2026-12-10):** `/product/:id` is a `:show` action of `ShopLive`, reached by `patch`, so it has the same header and drawer and the cart survives moving between the pages. (`ProductLive` used to send you back to `/?add=` to add an item.)
- [ ] **Cart persistence across reloads** (currently resets — the honest trade-off of server-held state).

### Side by side and visual parity
- [x] **Compare page (2026-12-09):** `apps/web-compare` on :4006 frames all six apps (scaled 1280px desktop layouts) and drives them through a `postMessage` bridge in `packages/devtools` (`bridge.ts`): Add to cart / Add ×10 in each app, ranked by time until the DOM settled; overlay toggles in every frame; live INP/LCP/TBT per card; apps that are down show their start command and reconnect on their own. Phoenix sends `frame-ancestors` for :4006 (its default `x-frame-options: SAMEORIGIN` blocked the frame).
- [ ] **One site, a path per app:** `/react`, `/solid`, ... behind one origin (Caddy locally, Vercel Microfrontends deployed). Needs a base path per app (Vite `base`, SvelteKit `paths.base`, Next `basePath`, trunk `--public-url`, a Phoenix scope); Phoenix and the APIs need a server host.
- [x] **Parity check (2026-12-09):** `pnpm parity` (`e2e/scripts/parity.ts`) compares the apps' computed styles for the shared storefront parts against the majority, product count and order, and pixels against a reference, into `e2e/parity-report/`. First run: React 5 differences, Solid 9, Next 12, Leptos 12, Svelte 17, Phoenix 18.
- [x] **Converge the storefront styling (2026-12-09):** 66 style differences down to 8. One Tailwind (4.3.5 in React, Next, Leptos and Phoenix; UnoCSS `presetWind4` with Tailwind's reset in Solid and Svelte, which fixes the palette, shadows, borders, `h3` sizes and button heights); React's shell, header, grid and card classes in every app; Next's leftover create-next-app CSS (Arial, white body, Geist) removed; Phoenix off daisyUI's theme for the storefront and listing products in insertion order instead of by name.
- [x] **Converge the layout (2026-12-10):** 0 differences; `pnpm parity --check` passes. React's cart-strategy panels and Phoenix's server-state banner moved behind an "Under the hood" header toggle, the "Products" headings went, and every app uses React's slide-out cart drawer (Svelte and Leptos had a permanent sidebar whose header button did nothing; Next had a `/cart` page). Phoenix no longer pops the drawer open on Add, like the others. Every cart button is labelled "Open cart", which the compare page's new **Open cart** action uses. Parity now also fails if two ports serve the same app (a stale Vite on `[::1]` once shadowed Next).
- [x] **Gate CI on parity (2026-12-10):** the **Visual parity** job installs Node, Rust + trunk and Erlang/Elixir, seeds the database, starts api-rest and runs `pnpm parity --prod --check`, which builds and serves all six production builds.
- [x] **Product detail parity (2026-12-10):** every app's `/product/:id` loads the product from the API (Solid, Svelte and Next.js showed mock data; Leptos had no route and its cards did not link) and uses web-react's layout. `pnpm parity` now checks this page too. On the way: Solid's UnoCSS never saw single-class attributes such as `class="p-6"` because vite-plugin-solid compiles them to unquoted `class=p-6`; `uno.config.ts` now also scans the source files.

## Phase 5: The Agent Interface (`apps/mcp-techstore`)
A consumer that isn't a browser. Same domain, exposed as tool schemas for an LLM.

- [x] **Phase 1 — Tools:**
    -   12 tools over Streamable HTTP (stateless transport, fresh server per request).
    -   The REST/tRPC/GraphQL adapter switch as a `backend` tool argument.
    -   `compare_backends` — fetches over all three, reports latency, payload size, and agreement.
    -   Cart as an opaque `bsk_<uuid>` handle, since MCP has no session.
    -   `GET /trace` — raw JSON-RPC frames in both directions, for watching the protocol.
    -   `scripts/smoke.ts` — end-to-end test driving a real MCP client.
- [x] **Phase 2 — Resources:** Prisma schema, GraphQL SDL (live introspection), OpenAPI document, and tRPC router served as readable MCP resources.
- [x] **Phase 3 — MCP Apps:** a `ui://` cart panel rendered as an interactive sandboxed iframe inside the conversation.
- [x] **MCP spec 2026-07-28 (2026-12-29):** moved to the v2 SDK and ext-apps 2.x. One entry point serves 2026-07-28 and 2025 clients; the smoke test runs as both.
- [ ] **Stretch:** `apps/api-mcp` — the same protocol placed as a *peer backend* talking straight to Prisma, to compare against this consumer-side placement.


## Phase 6: Framework Performance & Web Vitals Analytics
Goal: instrument each frontend to record real Web Vitals, then compare frameworks empirically.

- [x] **Telemetry infra:**
    -   `packages/db`: `PerformanceMetric` model (framework, metricName, value, path, testSession, createdAt).
    -   `packages/types/src/telemetry.ts`: `PerformanceMetricSchema`/`TelemetryPayloadSchema` (zod) + `initPerformanceTracker(framework)` browser client (PerformanceObserver-based: TTFB, DCL, Load, FCP, LCP, CLS, FID; batched, flushed via `fetch(..., { keepalive: true })` on `visibilitychange`/`pagehide`). Note: `navigator.sendBeacon` was tried first but dropped — for a cross-origin JSON body (which triggers a CORS preflight) Chrome was observed reporting the beacon as successfully queued while the actual POST silently failed server-side, with no way to detect it from the return value.
    -   `apps/api-rest`: `POST /telemetry` (single object or array) and `GET /telemetry` (filter by framework/metricName/path/testSession). No `/api` prefix — matches existing `/health`, `/products` convention.
    -   Wired into `web-react`, `web-solid`, `web-svelte` (SvelteKit `onMount`), `web-next` (client-component wrapper `PerformanceTracker.tsx`, since `layout.tsx` is a Server Component).
- [x] **Dashboard UI:** `web-react` `/performance-dashboard` route (linked from the header nav). Fetches `GET /telemetry`, aggregates averages by framework per metric (TTFB/FCP/LCP/CLS/FID/DCL/Load), renders one Recharts bar chart per metric with a fixed framework→color mapping (validated categorical palette, see `dataviz` skill), Path/Test Session filters, and empty/loading/error states. Verified end-to-end live in Chrome — confirmed a real beacon round-trip and correct chart rendering.
- [x] **Automated audit runner (2026-12-08):** `e2e/scripts/run-audits.ts`, run with `pnpm bench`. Visits all six apps (from the e2e app registry; unreachable ones are skipped), one discarded warm-up then `RUNS` cold runs each: load, wait until the page is idle (no long task *and* no DOM mutation for 500ms; without the DOM check React's simulated TanStack Query cart resolving 500ms after mount was counted as click cost), click the first "Add", wait for the DOM to settle. Records TTFB/FCP/LCP/CLS/DCL/Load from the Performance APIs and INP/TBT/heap/click cost from the devtools overlay, prints a median table, saves `e2e/bench-results/*.json` and POSTs one batch under a fresh `testSession` UUID. Remote images are stubbed and the apps' own telemetry POSTs are blocked.
- [x] **Production-mode bench (2026-12-08):** `pnpm bench:prod` (`run-audits.ts --prod`). Each app's production build and server come from the `prod` field of its entry in `e2e/apps.ts`: `vite preview` (React, Solid, SvelteKit), `next start`, a release `trunk` build, and Phoenix under `MIX_ENV=prod` after `assets.deploy`. Apps run one at a time, so no two servers compete for the CPU. The runner refuses to start if a port is already taken, and stops every server it started on exit or Ctrl-C. Build and serve logs go to `e2e/bench-results/logs/`.
- [x] **web-react: split the entry chunk (2026-12-29):** the dashboard and lab routes load on demand, and so do the tRPC and Apollo clients. Entry chunk 1,072 → 408 KB (320 → 126 KB gzip); TBT 150 → 0 ms, FCP 264 → 72 ms, mostly because the loading demo's deliberate 150 ms busy loop left the entry chunk (that alone gives FCP 104 ms and TBT 0). TanStack Query stays: the product list uses it.
- [ ] **Longer flows:** add a scroll, a second add, opening the cart and checkout; the runner measures one add-to-cart today.
- [ ] **"Stock Tsunami" challenge:** High-frequency local stock ticker per framework; custom timers logging FPS / main-thread block time; beacon `FPS_StockTsunami` / `Lag_StockTsunami` metrics; chart in the dashboard to compare VDOM vs signal-based rendering under load.

### Benchmark rigor (GitHub label `benchmark`)
From a review of the [Putnami benchmark write-up](https://putnami.dev/blog/how-fast-can-a-react-framework-be) (2026-12-10). Most of our median rankings do not survive a min/max overlap check, so these come first.

- [x] **[#18](https://github.com/JFinchy/playground/issues/18) Run spread, overlap and a noise floor (2026-12-10):** cells are median (fastest–slowest); an ordering per metric that only separates apps when ranges do not overlap; runs go in rotated rounds; `--aa` benches one app twice. First result: no app's click cost separates from any other's, including the baseline (React vs itself: 3.5 ms apart).
- [x] **[#19](https://github.com/JFinchy/playground/issues/19) Plain-JavaScript baseline storefront (2026-12-10):** `apps/web-vanilla` on port 4007, passes parity, overhead table in the bench output and README. Not on the compare page yet (it lays out six frames).
- [ ] **[#24](https://github.com/JFinchy/playground/issues/24) Measure DOM work, not mutation records:** the baseline shows 12 records per click to React's 8 while doing less, because one record can be a whole subtree.
- [x] **[#20](https://github.com/JFinchy/playground/issues/20) Scaling page (2026-12-11):** `?count=` 50 / 500 / 5,000 cards in every DOM storefront, production medians and per-round exponents, and cost against N on a [log–log chart](images/scaling.svg) with the vanilla baseline. See the [README scaling results](../README.md#scaling-50-500-and-5000-cards).
- [ ] **[#21](https://github.com/JFinchy/playground/issues/21) CPU throttling profile:** `THROTTLE=4 pnpm bench`.
- [ ] **[#22](https://github.com/JFinchy/playground/issues/22) Server CPU per request** for Next.js, SvelteKit and Phoenix: fixed-rate load, one pinned core, p99 latency (Linux).
- [ ] **[#23](https://github.com/JFinchy/playground/issues/23) "Where each app loses" and "What these numbers do not show"** in the README.
- [x] **[#25](https://github.com/JFinchy/playground/issues/25) Evaluate GPUI** (Rust, WASM, canvas-rendered): the first contender with no DOM. Verdict: as quick as the DOM apps to answer a press, two to three times slower to first show products, 3.4 MB gzip, and invisible to screen readers and DOM tooling.
  - [x] **Step 1, `apps/web-gpui` (2026-12-10):** grid, cart drawer and product page on GPUI 0.3's web target, port 4008, reading api-rest. 10.2 MB WASM (4.1 MB gzip, 1 MB of it embedded fonts), first frame with products in ~213 ms on WebGPU and ~1.5 s on the WebGL2 fallback. No DOM or accessibility tree for `getByRole`; clicks go by coordinates. Single-threaded, so no COOP/COEP. Not in `e2e/apps.ts`. Write-up in [its README](../apps/web-gpui/README.md).
  - [x] **Pixel-only parity and frame metrics (2026-12-29):** `pnpm parity:canvas` (averaged 8x8 blocks against web-vanilla) and `pnpm bench:frames` (all eight apps, from screencast frames). Inter cut to Latin: 999 KB to 229 KB gzip. Two product-page layout bugs fixed.

### Devtools overlay (`packages/devtools`, all six apps)
- [x] **Shared DOM-update overlay (2026-12-08):** framework-agnostic `MutationObserver` + one canvas, mounted outside `<body>` so it never observes itself. Heat-colored update outlines, a metrics HUD (FPS, mutations/s, long tasks/TBT, heap, LCP, CLS, INP, per-click DOM cost), layout-shift flashes and an LCP outline, all toggleable and persisted. Wired into React, Solid, Svelte and Next (source import), Phoenix (esbuild bundles the TS source) and Leptos (prebuilt `dist/auto.global.js` via trunk `copy-file`). Off under `navigator.webdriver`; `?devtools=1|0` overrides. `window.__techstoreDevtools.getStats()` exposes the numbers to scripts.
- [x] **Per-interaction benchmark into telemetry:** the audit runner posts `ClickMutations` and `ClickSettle` (plus `TBT`, `JSHeap`) and the dashboard charts them, with validated colors for all six frameworks.
- [ ] **Component-work highlighting:** a per-framework adapter that flashes *components* as they re-run (React Profiler `onRender`, a Solid/Svelte effect counter, a Leptos effect), next to the DOM view. That puts the "render vs. DOM patch" contrast on screen directly.
- [ ] **Toggleable app states in the panel:** move the React-only switches (cart strategy, API backend) into the shared panel where each app supports them, plus scenario toggles every app can honour: slow API (latency injection in `api-rest`), start checkout timer, Stock Tsunami on/off.
- [x] **Record INP, retire FID (2026-12-08):** INP replaced FID as a Core Web Vital in 2024. The tracker now records INP (worst interaction, grouped by `interactionId`, only when there was an interaction); `FID` stays in the enum so old rows still validate, and the dashboard shows it last as "FID (legacy)".

### Interactive Performance Lab (`web-react` → The Lab)
Goal: go beyond after-the-fact numbers — live, on-screen demonstrations of the mechanics behind Web Vitals, streaming, and loading/memory trade-offs. Lives under the existing Lab section (`apps/web-react/src/lab/`), not a new app — see rationale below.

- [x] **Paint Breakdown (`/lab/paint`):** `apps/web-react/src/lab/paint/PaintBreakdownDemo.tsx` + a standalone `apps/web-react/public/paint-sandbox.html` loaded in a same-origin `<iframe>` that a "Run" button reloads via a cache-busted `src`. The parent attaches real `PerformanceObserver`s (`paint`, `largest-contentful-paint`, `layout-shift`) to the iframe's `contentWindow` on each load, plots a live timeline of TTFB/FP/FCP/LCP, outlines the actual DOM element `entry.element` reports as the LCP candidate, and flashes elements named in `entry.sources` when a layout shift fires. **Verification note:** FP/FCP/LCP/layout-shift entries are spec'd to not report while `document.visibilityState !== "visible"`; the Chrome instance driven by this session's browser-automation tooling reports the tab as `hidden` even while actively controlling it, so those three metrics could not be confirmed end-to-end from here (TTFB and the sandbox's staged content/timing were confirmed). Do a quick manual check in a normal, focused browser tab before relying on this page.
- [x] **Streaming vs. Buffered (`/lab/streaming`):** New `GET /stream-demo` route on `apps/api-rest` (`?buffered=true` variant) writes real chunked HTTP output via `res.write()`, ~250ms apart, not a simulated delay. Client reads the streamed panel via `response.body.getReader()`/`TextDecoder` and renders each item as its chunk arrives, side by side with a buffered panel that waits for the full response. Verified live: streamed items landed at +260ms/+509ms/…/+2024ms while the buffered panel stayed empty until +2031ms.
- [x] **Loading & Memory Strategies (`/lab/loading`):** `apps/web-react/src/lab/loading/LoadingMemoryDemo.tsx` compares the same "heavy" widget loaded three ways — eager static import (`EagerWidget.tsx`), `React.lazy` + `Suspense` (`LazyWidget.tsx`, first code-splitting in this app), and manual `import()` on hover (`PrefetchWidget.tsx`) — each in its own real chunk, with a click-to-visible stopwatch, a static pros/cons table, and a live `performance.memory` heap sparkline (Chromium-only, with a fallback message elsewhere). Verified live: eager 0ms, lazy ~173ms load gap, prefetch-on-hover ~178ms absorbed before an instant 0ms click.

**Scope note:** built entirely inside `web-react` rather than as a new app or spread across frameworks — `web-solid`/`web-svelte` have no comparable demo-section scaffolding, and the streaming demo's authenticity comes from real HTTP chunked transfer (framework-agnostic), not from Next.js SSR. A cross-framework version — e.g. a real Suspense/SSR streaming demo in `web-next` — is a reasonable future follow-up, not started here.

## Phase 7: Advanced Gauntlet & UI Benchmarks
Full specs: [`docs/CHALLENGES.md`](CHALLENGES.md).

- [ ] **Challenge 1: The "Stock Tsunami" (High-Frequency Reactivity)** — see also the "Stock Tsunami" item in Phase 6 (same challenge, not duplicated here).
    - Implement mock WebSocket / Stock ticker backend simulation.
    - Build stock ticker display grids in React (optimized vs. naive), SolidJS, Svelte, and Leptos.
    - Add FPS/lag/render-count telemetry controls.
- [ ] **Challenge 2: The "Offline-First Sync Engine" (Async State Orchestration)**
    - Implement Client Offline status switcher.
    - Integrate LocalStorage/IndexedDB mutation queue.
    - Write online connection polling & automatic sequential sync engine.
- [ ] **Challenge 3: The "Dynamic PC Builder" (Deep Reactive Dependency Graphs)**
    - Add CPU, Motherboard, GPU, RAM, PSU categorization fields to DB.
    - Seed compatible hardware components (e.g., matching socket types and power constraints).
    - Implement declarative logic rules for parts verification inside each frontend.
- [ ] **Challenge 4: The "Progressive Enhancement Checkout" (SSR vs. SPAs)**
    - Implement a Next.js Server Components and Server Actions checkout wizard.
    - Create comparative client-only multi-step forms in React, Solid, and Svelte.
- [ ] **Challenge 5: The "WASM Heavy Cruncher" (Multi-threaded Data Analysis)**
    - Create a 100k sales orders dataset generator.
    - Build Web Worker data crunchers in JS and a native parallel WebAssembly implementation.
- [ ] **Challenge 6: The "Framework Performance & Web Vitals Analytics Dashboard" (Telemetry & Viz)** — mostly done in Phase 6 (telemetry model, ingestion API, `web-vitals` instrumentation, comparison dashboard). Remaining:
    - [x] Build the headless Playwright test runner (`e2e/scripts/run-audits.ts`, `pnpm bench`) to capture web vitals and post them to the database (see Phase 6).

## Phase 8: Documentation & Polish
- [x] **Usage Guide:** How to run/switch apps (root `README.md`).
- [x] **Tests in CI (2026-12-29):** every package's `test` script runs in a Node, Chromium or Rust job.
- [x] **Repo health pass (2026-12-08):** every package builds and lints; `"latest"` dependency ranges pinned to what was installed; TypeScript unified on 5.9; `web-solid` no longer emits `.jsx` next to its sources; GitHub Actions CI added.
- [ ] **Comparison Report:** bundle sizes are in the README's *Metrics* section; the dev-experience write-up is still to do.

## Phase 9: Agents and generated UI (2026-12-29)
Experiments beside the storefronts; each package's README says what was and was not tested.

### MCP
- [x] `apps/mcp-dummies`: fake servers for every capability of protocol 2026-07-28, with a conformance suite.
- [x] `apps/mcp-gateway`: hand-built gateway with a namespaced endpoint, passthrough routes, tool allow lists, traces and optional PII redaction.
- [x] `apps/mcp-rag`: retrieval over the docs and catalogue with local embeddings, scored against BM25.
- [x] `apps/gate-checks`: contract, fuzz and protocol checks of the four.
- [ ] Gateway and `mcp-rag` should refuse to start when another process holds their port on a wildcard address, as `mcp-techstore` does.
- [ ] Authentication for any of them; all listen on loopback without it.

### Agents
- [x] `apps/a2a-playground`: three scripted agents over A2A 1.0, acting on the store through the gateway.
- [ ] A model behind `src/brain.ts`.

### Streamed UI (`packages/stream-ui*`, `apps/gen-ui-lab`)
- [x] Wire format, tolerant parser and recorded streams; React and vanilla renderers; lab and bench.
- [x] AG-UI 1.0 transport (`stream-ui-agui`); Leptos renderer (`stream-ui-leptos`).
- [x] Solid and Svelte renderers, in the lab. Phoenix LiveView renderer (`stream-ui-phoenix`).
- [ ] The Leptos and Phoenix renderers in `gen-ui-lab`.
- [ ] Server CPU per push for the Phoenix renderer is unmeasured.
- [ ] Have a real model write a stream.

### Adaptive UI and WebMCP
- [x] `packages/adaptive-ui`: rules that change layout density from reading behaviour. Weights are hand-tuned.
- [ ] Measure whether it is right: its accuracy is unmeasured and no user has been studied.
- [x] `packages/webmcp`: storefront actions as WebMCP tools, tested against Chromium's flagged implementation.
- [ ] Wire it into the storefronts; try it with an agent.

## Library comparisons (state and styling)
Reviewed 2026-12-10. The framework comparison holds the page constant; these hold the framework
constant and vary one library, so the library is the only difference. Both reuse the bench
(#18: ranges, overlap, rounds) and parity.

**State** (label `state`):
- [x] **[#27](https://github.com/JFinchy/playground/issues/27) One React storefront, many cart stores (2026-12-29):** Context, Zustand, TanStack Query, `useSyncExternalStore`, XState, Jotai, Redux Toolkit, MobX, Valtio and signals, each its own chunk, selected by `?strategy=`, held to one behaviour check (`pnpm strategies`, in CI) and benched with `pnpm bench:prod --strategies`. Results in the README. Only the selected store is loaded now; before, all three ran at once.
- [ ] **[#28](https://github.com/JFinchy/playground/issues/28) The same store in every framework:** one XState / nanostores cart package, used from React, Solid, Svelte and vanilla, to separate the store's cost from the framework's cost of reacting to it.

**Styling** (label `styling`):
- [x] **[#29](https://github.com/JFinchy/playground/issues/29) Style lab (2026-12-29):** `apps/style-lab`, one storefront built with Tailwind 4, UnoCSS, Panda, vanilla-extract, StyleX, CSS Modules, plain CSS or Emotion, each held to the Tailwind build by `pnpm style-lab --check` (in CI). `pnpm style-lab` measures bytes, build and HMR time, FCP and blocking time, runtime rule insertion and style recalc. Results in the README. Replaces the per-app engines the PRD planned, which parity converged on purpose.

## Backlog
Not scheduled. Pick up when the phases above leave room.

- [ ] **Next.js Go route handlers.** Next.js 16.5 (2026-12-02) added experimental `route.go` files compiled by Turbopack into native executables, behind `experimental.goRoutes` (Go 1.24+). Add a Go route to `web-next` beside a TypeScript one and compare latency and cold start. Needs `web-next` upgraded from 16.1 first. See the [Next.js blog post](https://nextjs.org/blog/native-languages-in-nextjs).
- [ ] **TypeScript 7 (native Go compiler).** Pinned to 5.9 for now because `typescript-eslint` 8.x does not support TS 7. Revisit once the lint tooling does, and compare typecheck times.
- [ ] **Commit visual baselines and run them in CI.** `e2e/tests/__screenshots__` is not committed, so `pnpm test:visual` has nothing to diff on a fresh clone.
- [ ] **Leptos 0.6 → 0.8** (`web-leptos` and `stream-ui-leptos`) and lift the `getrandom =0.2.15` pin.
- [ ] **Seed 100+ products** (Phase 2 item; the seed currently creates 50).
- [ ] **PRD app never built:** `web-vue`. Build it or drop it from the PRD.
- [x] WebMCP tools wired into the seven DOM storefronts, loaded only where the API exists.
- [ ] Try them with a real agent and `chrome://flags`.

### Accessibility
- [x] `pnpm a11y` in CI for the five Node storefronts and the streamed-UI renderers in the lab (2026-12-30).
- [x] Cart dialog and product heading in `web-leptos` and `web-phoenix`; the CI step gates all seven.
- [ ] `web-phoenix` `mix test` does not run from a fresh checkout and one test is stale; CI does not run it.
- [ ] Try a screen reader: none has been used.

### Gateway observability
- [x] Gateway traces and metrics on the dashboard, and OTLP export (off by default).
- [ ] Try the export against a real collector. No tokens or cost: no model is called.
