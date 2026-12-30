<p align="center"><img src="docs/images/banner.svg" alt="TechStore Playground: one storefront, six frameworks" width="100%"></p>

<div align="center">

# TechStore Playground

**One store. Six frontends. Three API styles. Real performance numbers.**

[![CI](https://github.com/JFinchy/playground/actions/workflows/ci.yml/badge.svg)](https://github.com/JFinchy/playground/actions/workflows/ci.yml)
![TypeScript](https://img.shields.io/badge/TypeScript-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-20232A?logo=react&logoColor=61DAFB)
![SolidJS](https://img.shields.io/badge/SolidJS-2C4F7C?logo=solid&logoColor=white)
![Svelte](https://img.shields.io/badge/Svelte-FF3E00?logo=svelte&logoColor=white)
![Next.js](https://img.shields.io/badge/Next.js-000000?logo=nextdotjs&logoColor=white)
![Rust](https://img.shields.io/badge/Rust%20%2F%20WASM-000000?logo=rust&logoColor=white)
![Elixir](https://img.shields.io/badge/Elixir%20%2F%20Phoenix-4B275F?logo=elixir&logoColor=white)
![pnpm](https://img.shields.io/badge/pnpm-F69220?logo=pnpm&logoColor=white)
![Prisma](https://img.shields.io/badge/Prisma-2D3748?logo=prisma&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?logo=playwright&logoColor=white)

</div>

A Turborepo monorepo that pits **React, SolidJS, Svelte, Next.js, Leptos (Rust/WASM)
and Phoenix LiveView** against the *same* TechStore backend, exposed three ways:
**REST, tRPC and GraphQL**. On top of that sit live **Web Vitals telemetry**
collected from the frontends, a comparison **performance dashboard**, and a set of
**interactive demos** that make rendering, streaming and loading trade-offs visible.
It also ships an **MCP server** so an LLM can use the store as a tool.

![Performance Dashboard: one benchmark session comparing leptos, next, phoenix, react, solid and svelte across TTFB, FCP, LCP, CLS, INP, DCL, Load, DOM mutations per click, click-until-settled, Total Blocking Time and JS heap](docs/images/performance-dashboard.png)

<sub>One <code>pnpm bench</code> session: the same load-and-add-to-cart flow in all six apps, measured the same way.</sub>

## Highlights

| | |
| --- | --- |
| **Six frontends, one domain** | Same catalogue and cart in React, Solid, SvelteKit, Next.js, Leptos and Phoenix LiveView, each with its own styling engine. |
| **Three backends, one schema** | `api-rest`, `api-trpc` and `api-graphql` all sit on one shared Prisma/SQLite package. |
| **Live Web Vitals** | Frontends report TTFB, FCP, LCP, CLS, INP, DCL and Load to `POST /telemetry`; the dashboard charts them per framework. |
| **The Lab** | Interactive demos: concurrent rendering, tearing, paint timing, streaming, lazy loading and memory. |
| **Agent interface** | `mcp-techstore` exposes the store as MCP tools, resources and an in-chat cart panel. |
| **Visual regression** | A Playwright harness diffs each app against its own baseline screenshot. |

## Architecture

```mermaid
flowchart LR
    subgraph FE["Frontends"]
        R[web-react]
        S[web-solid]
        V[web-svelte]
        N[web-next]
        L["web-leptos (Rust/WASM)"]
        P["web-phoenix (LiveView)"]
    end

    subgraph API["APIs"]
        REST[api-rest]
        TRPC[api-trpc]
        GQL[api-graphql]
    end

    MCP["mcp-techstore (MCP server)"]
    DB[("packages/db<br/>Prisma + SQLite")]
    DASH["Performance Dashboard<br/>(web-react)"]

    R & S & V & N & L --> API
    P -->|Ecto, same SQLite file| DB
    MCP --> API
    REST & TRPC & GQL --> DB

    R & S & V & N -. "Web Vitals<br/>POST /telemetry" .-> REST
    REST -. "GET /telemetry<br/>(PerformanceMetric)" .-> DASH
```

## Apps & ports

| App | Port | Stack |
| --- | --- | --- |
| `web-react` | [4000](http://localhost:4000) | Vite + React. The main playground: Gauntlet, Lab, Dashboard. |
| `web-solid` | [4001](http://localhost:4001) | Vite + SolidJS |
| `web-svelte` | [4002](http://localhost:4002) | SvelteKit |
| `web-next` | [4003](http://localhost:4003) | Next.js |
| `web-leptos` | [4004](http://localhost:4004) | Rust/WASM (Leptos 0.6), served by `trunk`, Tailwind compiled at build time |
| `web-phoenix` | [4005](http://localhost:4005) | Phoenix 1.8 + LiveView, Ecto on the Prisma SQLite file |
| `web-vanilla` | [4007](http://localhost:4007) | No framework: plain TypeScript and hand-written DOM updates, the benchmark baseline |
| `web-gpui` | [4008](http://localhost:4008) | GPUI (Zed's Rust UI framework) as WASM: no DOM, painted into one canvas via WebGPU/WebGL2. Experimental: only the screen-based tools can see it (`pnpm parity:canvas`, `pnpm bench:frames`) ([README](apps/web-gpui/README.md)) |
| `web-compare` | [4006](http://localhost:4006) | All six storefronts side by side, driven together (plain TypeScript) |
| `style-lab` | [4009](http://localhost:4009) | One storefront, eight styling engines: `ENGINE=panda pnpm --filter style-lab dev` ([comparison](#styling-engines-pnpm-style-lab)) |
| `api-rest` | [3001](http://localhost:3001) | Express (also hosts `/telemetry` and `/stream-demo`) |
| `api-trpc` | [3002](http://localhost:3002) | tRPC |
| `api-graphql` | [3003/graphql](http://localhost:3003/graphql) | GraphQL (Pothos) |
| `mcp-techstore` | [3005](http://localhost:3005) | MCP server, Streamable HTTP at `POST /mcp` |

## Quick start

**Prerequisites:** [mise](https://mise.jdx.dev). `mise.toml` pins Node 24 and pnpm
10.28, and `mise install` fetches both; mise then puts them on PATH whenever you are in
the repo. CI reads the same file. Optional: Rust + [`trunk`](https://trunkrs.dev) for
`web-leptos`, Elixir for `web-phoenix`.

```bash
mise install                           # Node 24 + pnpm, from mise.toml
pnpm install
pnpm --filter @techstore/db generate   # generate the Prisma client
pnpm --filter @techstore/db db:push    # create the SQLite database
pnpm --filter @techstore/db seed       # optional: seed sample products
pnpm dev                               # web-react + all three APIs
```

Then open <http://localhost:4000>.

<details>
<summary>All dev and test commands</summary>

| Command | What it does |
| --- | --- |
| `pnpm dev` | `web-react` + `api-rest` + `api-trpc` + `api-graphql` |
| `pnpm dev:all` | Every app above, plus Solid, Svelte, Next, Leptos, the compare page and the MCP server (not Phoenix) |
| `pnpm dev:mcp` | `mcp-techstore` + the three APIs |
| `pnpm build` / `pnpm lint` / `pnpm typecheck` / `pnpm clean` | Turbo pipelines across the workspace |
| `pnpm test:visual` | Playwright visual-regression run |
| `pnpm test:visual:update` | Re-record baseline screenshots |
| `pnpm parity` | Cross-app visual parity: styles, products and pixels vs the majority (`e2e/parity-report/`) |
| `pnpm contact-sheet` | Tile every app's home page into one image |
| `pnpm bench` | Benchmark every running app and post the results to the Dashboard (`RUNS=10`, `APPS=web-react,web-solid`) |
| `pnpm bench:prod` | Build, start and benchmark every app in production mode (needs ports 4000-4007 free and `api-rest` running); add `--aa` for a noise-floor run or `--scaling` for 50/500/5,000 cards |
| `cd apps/web-phoenix && mix setup && mix phx.server` | Run the Phoenix app |

`web-leptos` needs `trunk` on your `PATH`; its first build compiles Rust and takes a while.

</details>

## Feature tour

### The Gauntlet
The home page of `web-react`: one shopping cart on ten different stores (React
Context, Zustand, TanStack Query, `useSyncExternalStore`, XState, Jotai, Redux
Toolkit, MobX, Valtio and signals), switchable from the header or with
`?strategy=`, with persistence, async promo codes and a checkout timer. The same ideas are
reimplemented in the other frameworks, e.g. the Phoenix cart lives in the LiveView
process instead of a client store.

![The Gauntlet: the live cart store and the store switcher above a grid of product cards, with three items in the cart](docs/images/gauntlet.png)

### The Lab
Self-contained demos under `web-react` → *The Lab*:

- **Concurrent Rendering**: time-slicing and interruption in React's concurrent mode.
- **External Store (Tearing)**: `useSyncExternalStore` vs. `useEffect`/`useState` on a fast-changing source.
- **Paint Breakdown**: reloads a sandboxed page and plots TTFB, FP, FCP and LCP live, outlining the element behind each metric and flashing layout shifts.
- **Streaming vs. Buffered**: a real chunked HTTP stream next to a buffered response of the same data.
- **Loading & Memory**: eager, `React.lazy` and prefetch-on-hover loading, with stopwatches and a live JS heap sparkline (Chromium only).

<table>
<tr>
<td width="50%"><img src="docs/images/lab-streaming.png" alt="Streaming vs. Buffered lab: the streamed panel shows items arriving every 250ms while the buffered panel shows them all at 2028ms"></td>
<td width="50%"><img src="docs/images/lab-loading.png" alt="Loading and Memory lab: eager, lazy and prefetch-on-hover widgets with their stopwatch timings and a live JS heap readout"></td>
</tr>
<tr>
<td align="center"><sub>Streaming vs. Buffered</sub></td>
<td align="center"><sub>Loading &amp; Memory</sub></td>
</tr>
</table>

### Performance Dashboard
`web-react` → *Dashboard* (`/performance-dashboard`) reads `GET /telemetry` and charts
average Web Vitals per framework, with Path and Test Session filters.

### Devtools overlay
Every app, Leptos and Phoenix included, carries the same floating **devtools** pill
(bottom right, or <kbd>Alt</kbd>+<kbd>Shift</kbd>+<kbd>D</kbd>). It comes from
`packages/devtools`, which watches the real DOM instead of any framework's internals,
so it behaves the same everywhere:

- **Highlight DOM updates:** outlines every element that changes, colored by how often
  it changes (violet once, then blue, amber, and red for constant churn).
- **Metrics HUD:** FPS, DOM mutations per second, long tasks and Total Blocking Time,
  JS heap, live LCP, CLS and INP, and the **DOM cost of your last click** (mutations,
  elements touched, milliseconds to the next frame).
- **Flash layout shifts** and **outline the LCP element**.

Toggles persist per app in `localStorage`. The overlay stays off under automation so
visual baselines stay clean; force it with `?devtools=1` or hide it with `?devtools=0`.

![Devtools overlay on web-react: violet outlines on the cart count, price and item list that just changed, a dashed red box where the product grid shifted, and the metrics HUD reporting the last click's DOM cost](docs/images/devtools-overlay.png)

> **Reading it alongside the "Renders" counter.** The overlay shows what each framework
> did to the DOM; the in-app *Renders* counter shows how much component code ran to
> get there. Start the checkout timer under React Context and the header re-renders
> every second while the overlay shows only the timer text changing. That gap is the
> whole VDOM-vs-signals story in one screen.

### Side by side (`web-compare`)
<http://localhost:4006> shows all six storefronts on one page, each in its own frame,
scaled from a 1280px desktop layout. The toolbar drives every app through the devtools
overlay (a small `postMessage` bridge in `packages/devtools`):

- **Add to cart**, **Add to cart ×10** and **Open cart** run in each app, and the page
  ranks them by time until the DOM settled, with each app's mutation count.
- **Highlight updates**, **Metrics HUD** and **Layout shifts** switch the overlay in
  every frame at once; each card also shows that app's live INP, LCP, TBT and last click.
- Apps that are not running say so, with the command to start them, and come up on
  their own once they answer.

Frames on localhost share one main thread, so actions run in one app at a time by
default, and `pnpm bench` stays the source of real numbers. Iframes are the only way to
put all six on one page: Phoenix renders over a websocket, Leptos is WASM, and Next.js
has its own server and router.

![The compare page after an Open cart run: a ranked bar chart of how long each app took to open its cart drawer, above six identical storefronts in a 3x2 grid, each card showing that app's live INP, LCP and TBT](docs/images/compare-page.jpg)

### MCP TechStore server
`apps/mcp-techstore` is an agent-facing consumer of the three APIs. It offers 11 tools
(including `compare_backends`, which compares latency, payload size and agreement
across REST/tRPC/GraphQL), schema resources, a `/trace` view of raw JSON-RPC frames,
and an interactive cart panel (`show_cart`). Details in its
[README](apps/mcp-techstore/README.md).

### Visual regression and parity
`e2e/` holds a Playwright harness that diffs each app against its own stored
screenshot, with remote images stubbed and animations and live counters neutralised.
`pnpm parity` checks the six apps against each other on the home page and a product
page: computed styles of the shared parts (flagging whichever app differs from the
majority), product order, and a pixel diff, written to an HTML report. All six match (0
differences, under 0.6% of pixels), and CI enforces it: a job builds and serves every
app's production build and runs `pnpm parity --prod --check` on each PR. Each app's demo internals (React's
live cart store and switcher, Phoenix's server-state note) sit behind an **Under the
hood** button in the header. Details in the [e2e README](e2e/README.md).

Parity compares looks; `pnpm behaviour` compares what the storefronts do (cart, promo codes,
the reservation across a reload, a failing API), and CI runs it too.

## Metrics

### Client bundle size

Production builds, measured 2026-12-08. Sizes are the JS, CSS and WASM each app ships
to the browser, summed across all routes and gzipped at level 9.

| App | gzip | raw | Note |
| --- | ---: | ---: | --- |
| `web-solid` | 39 KB | 131 KB | |
| `web-svelte` | 61 KB | 171 KB | SvelteKit client output |
| `web-leptos` | 206 KB | 722 KB | 198 KB of that is the WASM binary (release build) |
| `web-next` | 240 KB | 859 KB | Includes the Next.js/React runtime |
| `web-react` | 309 KB | 1,053 KB | Also carries the Lab and the Recharts dashboard; its cart store is a separate chunk |

These apps are **not feature-equivalent yet** (see the roadmap), so read this as "what each
app costs today", not as a framework verdict. `web-react` does the most; the Gauntlet
parity work in Phase 4 is what will make the comparison fair.

### Codebase

Lines of source (TS/JS/Svelte/Rust/Elixir/CSS/HTML) per package, excluding lockfiles and vendored assets:

| Package | Lines | | Package | Lines |
| --- | ---: | --- | --- | ---: |
| `web-phoenix` | 2,656 | | `web-svelte` | 605 |
| `web-react` | 2,499 | | `e2e` | 393 |
| `mcp-techstore` | 2,412 | | `packages/types` | 176 |
| `web-solid` | 710 | | `api-rest` | 96 |
| `web-leptos` | 604 | | `api-graphql` | 70 |
| `web-next` | 509 | | `api-trpc` | 50 |
| | | | `packages/db` | 37 |

About 11,400 lines in total, across 13 packages and 6 languages. The three APIs are tiny
by design: they are thin layers over one shared Prisma package.

### Benchmarks (`pnpm bench`, `pnpm bench:prod`)

`pnpm bench` drives the same flow through every running app: a cold load, then one
add-to-cart click once the page is idle. It records Web Vitals and the click's DOM
cost, then posts everything to the Dashboard as one *Test Session*. Each app gets a
discarded warm-up visit, then the measured runs go in rounds: each round visits every
app once, in a rotated order, so drift on the machine lands on all of them alike.
`pnpm bench:prod` does the same against production builds: it builds every app and
serves each on its usual port (`vite preview`, `next start`, a release `trunk` build,
Phoenix under `MIX_ENV=prod`), then stops them all.

How to read the results:

- **Every cell is median (fastest–slowest)**, not a lone median.
- **A ranking only counts if it survives overlap:** A beats B only when A's slowest run
  beat B's fastest. Otherwise the two are "≈", indistinguishable on this machine.
- **`--aa` benches one app twice**, as `react` and `react#2`, to show how far identical
  code scatters (the noise floor).
- **`web-vanilla` is the baseline:** the same storefront with no framework. The overhead
  table subtracts its median where the ranges do not overlap.

> **`web-react`'s load numbers below are too high.** A lab demo's deliberate 150 ms busy
> loop was in the entry chunk of every page (fixed since). Its FCP, LCP, products painted and
> blocking time include it, here, in the on-screen table and in the scaling section (table,
> fitted exponents and chart). To be re-measured.

**Production builds** (2026-12-29, 7 rounds, `RUNS=7 pnpm bench:prod --aa`; times in ms):

| App | FCP | LCP | Products painted | Click until DOM settled | TBT | DOM mutation records per click |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `web-vanilla` | 60 (52–60) | 80 (76–92) | 100 (95–107) | 37 (34–43) | 0 | 12 |
| `web-svelte` | 44 (40–52) | 88 (80–100) | 115 (104–122) | 37 (30–44) | 0 | 9 |
| `web-solid` | 64 (60–64) | 84 (80–84) | 113 (112–134) | 39 (34–51) | 0 | 8 |
| `web-leptos` | 32 (24–32) | 84 (84–92) | 114 (111–121) | 43 (38–51) | 0 | 12 |
| `web-phoenix` | 60 (52–92) | 84 (84–92) | 118 (115–124) | 47 (44–49) | 0 | 28 |
| `web-next` | 68 (64–76) | 84 (80–88) | 145 (140–148) | 41 (32–43) | 0 | 9 |
| `web-react` | 248 (248–252) | 312 (304–320) | 366 (338–374) | 42 (34–45) | 146 (145–148) | 9 |
| `web-react` again (A/A) | 252 (252–256) | 312 (304–360) | 372 (343–385) | 42 (33–51) | 147 (146–147) | 9 |

What survives overlap:

| Metric | Ordering (`<` separates, `≈` cannot tell) |
| --- | --- |
| FCP | leptos < svelte ≈ phoenix ≈ vanilla ≈ solid ≈ next < react |
| LCP | everything else < react |
| Products painted | vanilla ≈ solid ≈ leptos ≈ svelte ≈ phoenix < next < react |
| Click until DOM settled | no ordering separates the apps |
| TBT | everything else < react |
| INP | no app separates (Chrome reports it in 8 ms steps here) |

Overhead over the baseline (ms, ≈ = ranges overlap):

| App | FCP | LCP | Products painted | Click until DOM settled | TBT |
| --- | ---: | ---: | ---: | ---: | ---: |
| `web-react` | +188 | +232 | +266 | ≈ | +146 |
| `web-next` | +8 | ≈ | +44 | ≈ | ≈ |
| `web-phoenix` | ≈ | ≈ | +18 | +10 | ≈ |
| `web-leptos` | −28 | ≈ | +14 | ≈ | ≈ |
| `web-solid` | ≈ | ≈ | +12 | ≈ | ≈ |
| `web-svelte` | ≈ | ≈ | ≈ | ≈ | ≈ |

What this run supports, and what it does not:

- **On this page, click cost barely differs.** Every app settles a click in 30–51 ms, and
  React benched twice moved 0.5 ms between medians. Only Phoenix separates from the
  baseline, by about 10 ms: its click is a server round trip.
- **Loading is where frameworks cost something.** React adds about 190 ms to first paint,
  270 ms to painted products and a 146 ms startup task (inflated: see the note above).
  Next.js adds 44 ms to painted products; Phoenix, Leptos and Solid 12–18 ms; Svelte's cost
  is within the noise. Leptos paints its empty shell before the baseline does.
- **The mutation count measures records, not work.** One `MutationObserver` record can
  be a whole inserted subtree or one changed text node. The baseline patches three text
  nodes where React swaps a block, so it shows 12 records to React's 9 while doing less.
  The column is kept for the record, not for ranking
  ([#24](https://github.com/JFinchy/playground/issues/24)).

**What production buys each app** (dev server, then production build, same day, 2026-12-09;
React's row predates the single-store cart):

| App | LCP | Click until DOM settled | TBT |
| --- | ---: | ---: | ---: |
| `web-solid` | 216 → 92 ms | 34 → 36 ms | 0 → 0 ms |
| `web-svelte` | 248 → 80 ms | 36 → 35 ms | 0 → 0 ms |
| `web-next` | 96 → 68 ms | 32 → 32 ms | 30 → 0 ms |
| `web-phoenix` | 84 → 68 ms | 45 → 47 ms | 0 → 0 ms |
| `web-leptos` | 168 → 84 ms | 52 → 42 ms | 14 → 0 ms |
| `web-react` | 396 → 320 ms | 58 → 39 ms | 161 → 147 ms |

What the numbers say (the 2026-12-09 table is medians only, so treat small gaps as noise):

- **Production mostly fixes loading, not clicks.** Bundling cuts Solid's and Svelte's LCP
  by about 3x, because their dev servers serve every module unbundled. Click cost barely
  moves, except for React (StrictMode and dev-only checks are gone) and Leptos (release WASM).
- **React's blocking time was a demo's busy loop, not React.** These tables were measured
  while the Lab's loading demo, whose eager widget busy-waits 150 ms on import to simulate a
  heavy module, was in the entry chunk of every page. The dashboard, the Lab and the Apollo
  and tRPC clients are now split out. A React-only run on 2026-12-29 (7 rounds, medians in ms):

  | | FCP | LCP | Products painted | TBT | Entry chunk |
  | --- | ---: | ---: | ---: | ---: | ---: |
  | Before | 264 | 360 | 403 | 150 | 1,072 KB |
  | Only the loading demo lazy | 104 | 160 | 220 | 0 | 1,065 KB |
  | Full split | 72 | 148 | 188 | 0 | 408 KB |

  Most of the gain is the busy loop. The smaller chunk (126 KB gzip) takes about 30 ms more
  off first paint. The cross-framework tables have not been re-run since.
- **Leptos was slow because of its setup, not WASM.** It loaded the Tailwind Play CDN,
  which compiles CSS in the browser before the first paint, and rendered fake data after
  a 500 ms sleep. With build-time Tailwind and real API data (2026-12-09) its production
  LCP went from 1,548 ms to 84 ms.
- **Next.js and Phoenix render on the server**, which is why their first paint is early.
- **Phoenix's 28 mutation records** are 15 of LiveView's own loading-state bookkeeping
  on the clicked button (`phx-click-loading` and `data-phx-ref-*`, on every LiveView
  click) and 13 for the cart itself. It was 33 while the
  drawer's timer, item list and promo box were rendered with `:if`: the first item made
  the timer appear mid-drawer and the patcher re-matched every row after it. They are now
  always rendered and hidden with a class.
- **JS heap is left out.** Chrome rounds `performance.memory` into coarse buckets unless
  a page is cross-origin isolated, so most apps read exactly 9.5 MB. It is still recorded.

Compare apps within one session: a run on a busier machine shifts every app together
(an earlier dev session on this machine read about 10 ms faster across the board). All of
this is one laptop, with no CPU throttling, and every app was written by the same author,
with web-react's markup as the parity reference.

### React cart stores (`pnpm bench:prod --strategies`)

The framework is held constant and only the cart store changes. All ten pass the same
behaviour check (`pnpm strategies`), and only the selected one is downloaded.

Production build, 2026-12-29, 7 rounds. Renders count every React component function
that ran; a tick is one second of the reservation countdown.

| Store | Renders per Add | Renders per tick | Store + library, gzip | Lines | Click until DOM settled, ms |
| --- | ---: | ---: | ---: | ---: | ---: |
| `useSyncExternalStore` (no library) | 5 | 1 | 0.9 KB | 49 | 41 (33–48) |
| React Context | 6 | **6** | 1.0 KB | 84 | 42 (29–45) |
| TanStack Query | 7, in 3 commits | 1 | 1.1 KB ¹ | 67 | 43 (40–46) |
| Zustand | 5 | 1 | 1.9 KB | 52 | 42 (33–78) |
| Valtio | 5 | 1 | 3.0 KB | 49 | 34 (31–42) |
| Signals (`@preact/signals-react`) | 5 | 1 | 3.4 KB | 71 | 41 (33–49) |
| Jotai | 5 | 1 | 4.5 KB | 55 | 41 (33–50) |
| Redux Toolkit | 5 | 1 | 10.6 KB ² | 65 | 42 (33–82) |
| XState | 5 | 1 | 14.3 KB | 117 | 36 (33–60) |
| MobX | 5 | 1 | 14.4 KB | 74 | 38 (32–44) |

¹ Excluding TanStack Query itself, which the app already uses for data.
² Recharts also uses Redux Toolkit, but loads only with the dashboard, so the storefront
downloads it when this store is selected. The click times above predate that split (2026-12-29).

- **No store's click time separates from any other's.** Neither does first paint or
  blocking time. On a page this size the choice is not a speed decision.
- **Context is the one that re-renders differently.** Every tick re-runs all five cart
  readers and the provider; every other store re-runs only the timer. It is already split
  into state and actions contexts, so adding does not re-render the grid.
- **Where a hook sits matters more than which library it is.** With `useMutation` called
  in the grid, TanStack Query did 207 renders per Add; moved into the Add button, 7.
- **Bytes and lines are the real spread:** about 1 KB for no library against 14 KB for
  XState or MobX. XState's extra lines buy an explicit statechart for the timer and promo.

### Styling engines (`pnpm style-lab`)

One React storefront, built eight times with a different styling engine each time
(`apps/style-lab`). The DOM is identical, and `pnpm style-lab --check` (in CI) holds every
engine to the Tailwind build: every computed property of every element and every pixel, at
two widths, with a button hovered, the cart open and on a product page. Colours are
compared as painted sRGB, within 2 in 255, because Vite's minifier rewrites some engines'
`oklch()` as hex.

Production build, localhost, unthrottled, 2026-12-29. Bytes are gzipped. Build and HMR are
3 samples each; the page figures are 7 rounds, median (fastest–slowest). **The HMR column is
wrong:** the dev server ran in production mode. To be re-measured.

| Engine | CSS KB | JS KB | Total KB | Build, ms | HMR, ms | Rules added at runtime |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Tailwind 4 | 3.7 | 61.6 | 65.3 | 1,266 | 180 (91–202) | 0 |
| UnoCSS (`presetWind4`) | 3.8 | 61.6 | 65.4 | 1,700 | 235 (215–305) | 0 |
| Panda | 3.2 | 68.2 | 71.4 | 1,706 | 113 (103–227) | 0 |
| vanilla-extract | 2.7 | 60.9 | 63.6 | 1,469 | 237 (235–268) | 0 |
| StyleX | 3.4 | 61.9 | 65.3 | 1,387 | 268 (255–376) | 0 |
| CSS Modules | 3.0 | 61.3 | 64.3 | 1,163 | 178 (117–225) | 0 |
| Plain CSS | 2.8 | 62.6 | 65.4 | 1,085 | 87 (31–144) | 0 |
| Emotion (`@emotion/css`) | 1.3 ¹ | 68.3 | 69.6 | 1,121 | 101 (95–211) | 8 |

¹ The shared reset only; Emotion's own styles are in the JS.

At 5,000 cards:

| Engine | Products painted, ms | Blocking time, ms | Style recalc on first Add, ms | on first cart open, ms |
| --- | ---: | ---: | ---: | ---: |
| Tailwind 4 | 624 (615–629) | 346 (341–349) | 0.2 | 1.5 |
| UnoCSS | 626 (607–635) | 351 (334–359) | 0.2 | 1.3 |
| Panda | 647 (639–664) | 351 (349–360) | 0.1 | 0.8 |
| vanilla-extract | 609 (595–619) | 333 (321–338) | 0.1 | 0.8 |
| StyleX | 642 (618–648) | 365 (347–370) | 0.1 | 0.7 |
| CSS Modules | 603 (600–610) | 327 (325–333) | 0.1 | 0.8 |
| Plain CSS | 611 (601–628) | 335 (327–346) | 0.1 | 0.8 |
| Emotion | **719** (712–730) | **441** (434–450) | **9.5** (9.3–9.5) | **10.7** (9.9–10.8) |

- **Only runtime CSS-in-JS costs anything you could notice.** Emotion's first Add inserts
  the badge's rules, and the browser recalculates styles for the whole page: 9.4 ms and 6
  rules in a one-off check, then 0 ms and no rules on the second Add. It also paints later
  and blocks longer. This is `css()` called during render, which styles that depend on
  props need; static styles hoisted to module scope were not measured.
- **At 50 cards nothing separates** except Emotion's recalc on Add (0.3 ms against 0.1–0.2).
- **Among the other seven, the choice is not a speed decision.** Panda and StyleX paint
  5,000 cards a little after CSS Modules, by about 40 ms in 600.
- **Panda is not free of runtime JavaScript:** `css()` turns style objects into class names
  in the browser, so it ships about 7 KB more than the others.
- **HMR is too noisy to rank**, and Tailwind and UnoCSS are edited in a TypeScript class
  list where the others are edited in a style file.
- **UnoCSS's Tailwind mode is close, not identical:** `transition-colors` has a different
  property list and a longer duration, so the shared class list spells both out.

How they differ to work with (from each tool's design; not measured):

| Engine | Type-checked styles | Theme | A value known only at runtime |
| --- | --- | --- | --- |
| Tailwind, UnoCSS | No (editor completion) | `@theme` / config | CSS variable or `style`; class names must be written in full |
| Panda | Yes | tokens in config, then codegen | CSS variable; styles are extracted at build time |
| vanilla-extract | Yes | typed theme contracts | CSS variable (`assignInlineVars`) |
| StyleX | Yes | `defineVars`, `createTheme` | function styles, compiled to CSS variables |
| CSS Modules, plain CSS | No | CSS custom properties | CSS variable or `style` |
| Emotion | Yes (object styles) | JavaScript or CSS variables | pass it in |

### On screen: every app, canvas included (`pnpm bench:frames`)

The other benchmarks read the DOM, which GPUI does not have. This one reads only Chrome's
screencast frames, so all eight apps are measured the same way: how long until the first
product's Add button is on screen, and how long from a press on it until the cart badge is.

Production build, localhost, images stubbed, headless Chromium with WebGPU, 2026-12-29,
7 rounds, median (fastest–slowest). Frames are about 8 ms apart.

| App | Products on screen, ms | Press to badge on screen, ms |
| --- | ---: | ---: |
| `web-vanilla` | 59 (55–62) | 16 (9–23) |
| `web-phoenix` | 60 (59–92) | 24 (23–27) |
| `web-leptos` | 69 (66–83) | 19 (18–22) |
| `web-solid` | 69 (68–71) | 15 (10–23) |
| `web-svelte` | 75 (73–82) | 17 (14–20) |
| `web-next` | 82 (76–88) | 21 (11–25) |
| `web-gpui` | 182 (180–192) | 19 (12–30) |
| `web-react` | 300 (298–311) | 23 (11–30) |

- **No app answers a press measurably faster than another**, canvas or DOM.
- **GPUI's cost is the start**: it compiles 8.7 MB of WASM (3.4 MB gzip, which localhost
  hides) and sets up the GPU before it can draw. Without WebGPU it takes about 1.4 s.
- **The press is fired from inside the page.** An automated mouse click makes headless
  Chromium hold a DOM page's next frame for about 40 ms. GPUI cancels `pointerdown` and
  does not pay it: with real clicks web-vanilla read about 50 ms against GPUI's 15–20.
- Server-rendered apps paint their buttons before they respond; the first column is paint,
  not interactivity.

### Scaling: 50, 500 and 5,000 cards

Every DOM storefront accepts `?count=N` on its home page and repeats the real catalogue to
exactly N cards, retaining product IDs for working detail links and cart operations. Valid
fractions are floored, invalid values leave the ordinary catalogue unchanged, and allocation
is capped at 5,000 cards. `?count=0` intentionally renders an empty grid. GPUI is excluded:
it draws to a canvas and has no DOM grid for the shared bench to measure.

Reproduce the production run with `api-rest` running:

```bash
RUNS=5 COUNTS=50,500,5000 pnpm bench:prod --scaling
```

**Results from 2026-12-29**, on an Apple M1 Pro with no CPU throttling: one warm-up and
five measured visits per app/count, independently permuted in each round (seed `539234832`).
There were no warm-up failures, measured failures or skipped subjects. Every cell below is a
**median of five samples**, in milliseconds; each triplet is ordered **50 / 500 / 5,000 cards**.
These are medians rather than five-sample ranges, so do not rank small gaps.

| App | Response (TTFB) | Products painted | Click to last DOM mutation |
| --- | ---: | ---: | ---: |
| `web-react` | 4.5 / 4.2 / 2.7 | 317 / 389 / 1,113 | 34.9 / 33.8 / 70 |
| `web-solid` | 4.2 / 4.1 / 4.3 | 75.5 / 143 / 739 | 28.4 / 34.6 / 64.2 |
| `web-svelte` | 7.5 / 4.9 / 4.5 | 96.2 / 134 / 581 | 35.9 / 34.8 / 54.4 |
| `web-next` | 24.5 / 38.9 / 241 | 144 / 216 / 918 | 28.7 / 34.1 / 66.2 |
| `web-leptos` | 2.7 / 2.7 / 2.6 | 95.7 / 157 / 841 | 29.3 / 34.6 / 68.9 |
| `web-phoenix` | 6.3 / 12.1 / 70 | 107 / 227 / 841 | 43.3 / 66.1 / 363 |
| `web-vanilla` | 3.7 / 4 / 3.1 | 87.9 / 120 / 616 | 30.1 / 35.1 / 57.9 |

React's click at 5,000 cards was 225 ms on 2026-12-11 and is 70 ms now. The framework did
not change: the old cart was one React Context that the product grid also read, so every Add
re-rendered all 5,000 cards. Adding now goes through a context that never changes.

![Seven per-framework log–log charts of response, products-painted and click-to-last-DOM-mutation cost at 50, 500 and 5,000 cards, with the vanilla baseline dashed in each panel. All fitted slopes are below linear.](docs/images/scaling.svg)

The chart repeats `web-vanilla` as a dashed baseline in every panel. A missing point would
break its line and an incomplete point would be hollow; this run has neither. The accessible
SVG description includes every median and sample count.

For each round and metric, the runner fits `log(cost) = a + b log(N)` through the three sizes.
The empirical slope `b` is shown below as **median (range across the five rounds), median R²**;
1.00 would be linear over this interval. Fits are withheld unless every round has every count.

| App | Response exponent | Products-painted exponent | Click exponent |
| --- | ---: | ---: | ---: |
| `web-react` | -0.09 (-0.14–-0.01); 0.84 | 0.27 (0.27–0.28); 0.87 | 0.15 (0.13–0.19); 0.72 |
| `web-solid` | 0.01 (-0.11–0.09); 0.44 | 0.49 (0.45–0.51); 0.94 | 0.17 (0.12–0.22); 0.88 |
| `web-svelte` | -0.03 (-0.13–0.14); 0.79 | 0.39 (0.35–0.43); 0.88 | 0.10 (0.05–0.15); 0.67 |
| `web-next` | 0.50 (0.48–0.62); 0.89 | 0.41 (0.37–0.42); 0.89 | 0.17 (0.14–0.19); 0.89 |
| `web-leptos` | -0.02 (-0.03–0.01); 0.26 | 0.47 (0.45–0.51); 0.91 | 0.17 (0.10–0.20); 0.88 |
| `web-phoenix` | 0.52 (0.49–0.61); 0.95 | 0.45 (0.38–0.46); 0.97 | 0.46 (0.45–0.47); 0.89 |
| `web-vanilla` | -0.02 (-0.13–0.08); 0.46 | 0.42 (0.40–0.50); 0.87 | 0.14 (0.09–0.17); 0.65 |

**No framework grew faster than linear in this run:** every fitted slope, including the ends
of the per-round ranges, is below 1. The steepest median slopes are Phoenix response (0.52),
Next.js response (0.50), Leptos products-painted (0.47), and Phoenix click cost (0.46). At
5,000 cards the largest medians are Next.js response (241 ms), React products-painted
(1,113 ms), and Phoenix click (363 ms). A slope below 1 does not mean large pages are cheap: fixed startup costs at 50 cards
lower the fitted slope, while absolute costs still rise substantially.

These are three-point empirical fits, not asymptotic complexity claims or predictions beyond
5,000 cards. In particular, small response timings are noisy and some negative TTFB slopes have
low R². ProductsPaint is measured from navigation start until exactly N cards (including their
product links) have committed and reached a following double-`requestAnimationFrame` paint,
before waiting for Load; this avoids comparing SSR Load with a CSR page whose grid arrives
later. Click timing ends at the last DOM mutation after a 150 ms quiet window, **not** at a
confirmed paint. Load, LCP and the other Web Vitals remain secondary measurements in the raw
run. Product images are stubbed, each measured Add click must increase the real cart count,
and incomplete subjects are excluded from rankings rather than silently censored.

Live numbers from your own browsing land in the same Dashboard under their own sessions.

## Project structure

```text
apps/
  api-rest/  api-trpc/  api-graphql/    # three APIs over one schema
  mcp-techstore/                         # MCP server for LLM clients
  web-react/  web-solid/  web-svelte/    # Vite / SvelteKit frontends
  web-next/  web-leptos/  web-phoenix/   # Next.js, Rust/WASM, Elixir
  web-compare/                           # all six side by side, driven together
  style-lab/                             # one storefront, eight styling engines
packages/
  db/                                    # Prisma schema (SQLite) + seed
  devtools/                              # shared DOM-update overlay + metrics HUD
  types/                                 # Zod schemas + Web Vitals tracker
e2e/                                     # Playwright visual regression
docs/                                    # ROADMAP.md, CHALLENGES.md, PRD.md
manual-testing-inbox/                    # what still needs a human click-through
```

## Roadmap

Full detail lives in [`docs/ROADMAP.md`](docs/ROADMAP.md); the benchmark challenge specs
are in [`docs/CHALLENGES.md`](docs/CHALLENGES.md).

- [x] Monorepo, shared Prisma/Zod packages, REST, tRPC and GraphQL APIs
- [x] React playground: Gauntlet, Lab demos, ten cart stores compared
- [x] Web Vitals telemetry and comparison dashboard
- [x] Phoenix LiveView app and MCP tools/resources
- [x] Playwright visual-regression harness
- [x] Style lab: eight styling engines held to identical output
- [x] CI: every package builds and lints on each push and pull request
- [ ] Gauntlet feature parity in Solid, Next.js and Svelte
- [ ] `web-leptos` on real API data instead of mock products
- [x] Automated benchmark runner (`pnpm bench`)
- [x] Production-mode benchmark (`pnpm bench:prod`)
- [ ] Benchmark challenges: Stock Tsunami, Offline-First Sync, PC Builder, SSR checkout, WASM Cruncher

**Backlog:** Next.js 16.5's experimental Go route handlers (`route.go`), TypeScript 7,
committed visual baselines, and more. See the
[backlog in the roadmap](docs/ROADMAP.md#backlog).
