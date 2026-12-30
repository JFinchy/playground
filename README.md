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
**REST, tRPC and GraphQL**, with a fourth API (**Connect-RPC**) for comparing protocols. On top of that sit live **Web Vitals telemetry**
collected from the frontends, a comparison **performance dashboard**, and a set of
**interactive demos** that make rendering, streaming and loading trade-offs visible.
It also ships an **MCP server** so an LLM can use the store as a tool, and a set of
[agent and streamed-UI experiments](#agents-and-generated-ui).

![Performance Dashboard: one benchmark session comparing leptos, next, phoenix, react, solid and svelte across TTFB, FCP, LCP, CLS, INP, DCL, Load, DOM mutations per click, click-until-settled, Total Blocking Time and JS heap](docs/images/performance-dashboard.png)

<sub>One <code>pnpm bench</code> session: the same load-and-add-to-cart flow in all six apps, measured the same way.</sub>

## Highlights

| | |
| --- | --- |
| **Six frontends, one domain** | Same catalogue and cart in React, Solid, SvelteKit, Next.js, Leptos and Phoenix LiveView, each with its own styling engine. |
| **Four backends, one schema** | `api-rest`, `api-trpc`, `api-graphql` and `api-grpc` all sit on one shared Prisma/SQLite package. |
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

    GRPC["api-grpc :3004<br/>(Connect, gRPC, gRPC-Web)"]
    MCP["mcp-techstore (MCP server)"]
    DB[("packages/db<br/>Prisma + SQLite")]
    DASH["Performance Dashboard<br/>(web-react)"]

    R & S & V & N & L --> API
    P -->|Ecto, same SQLite file| DB
    MCP --> API & GRPC
    REST & TRPC & GQL & GRPC --> DB

    R & S & V & N -. "Web Vitals<br/>POST /telemetry" .-> REST
    REST -. "GET /telemetry<br/>(PerformanceMetric)" .-> DASH
```

The agent experiments sit in front of that:

```mermaid
flowchart LR
    A2A["a2a-playground<br/>(three scripted agents)"] -->|MCP| GW["mcp-gateway :3500"]
    GW --> MCP["mcp-techstore :3005"]
    GW --> RAG["mcp-rag :3010<br/>(docs + catalogue search)"]
    GW --> DUM["mcp-dummies :3300-3304"]
    MCP --> API["api-rest, api-trpc, api-graphql, api-grpc"]
```

`a2a-playground` starts its own gateway and `mcp-techstore` on ports of its own.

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
| `api-grpc` | 3004 | Connect-RPC: Connect, gRPC and gRPC-Web on one port, loopback only unless `HOST` is set. No storefront uses it ([README](apps/api-grpc/README.md)) |
| `mcp-techstore` | [3005](http://localhost:3005) | MCP server, Streamable HTTP at `POST /mcp` |

Agent and UI experiments ([what they are](#agents-and-generated-ui)):

| What | Port | Start it with |
| --- | --- | --- |
| `mcp-dummies`: fake MCP servers | 3300-3304 | `pnpm dev:dummies` |
| `mcp-rag`: MCP search over the docs and catalogue | 3010 | `pnpm dev:rag` (first run downloads a model, about 35 MB) |
| `mcp-gateway`: one address for the MCP servers | 3500 | `pnpm dev:gateway` (also starts its upstreams and the APIs they call) |
| `a2a-playground`: agents over A2A | 3850-3856 | `pnpm --filter a2a-playground dev` (page on 3850) |
| `gen-ui-lab`: streamed UI in React, vanilla, Solid or Svelte | [3600](http://localhost:3600) | `pnpm --filter gen-ui-lab dev` |
| `stream-ui-leptos`: the Leptos renderer's harness | 3660 | `pnpm --filter @techstore/stream-ui-leptos dev` (needs Rust) |
| `stream-ui-phoenix`: the LiveView renderer's harness | 3750 | `pnpm --filter @techstore/stream-ui-phoenix dev` (needs Elixir) |
| `stream-ui-agui`: streamed UI over AG-UI | 3800 | `pnpm --filter @techstore/stream-ui-agui serve` |
| `adaptive-ui` demo | [3700](http://localhost:3700) | `pnpm --filter @techstore/adaptive-ui dev` |
| `webmcp` demo | [3900](http://localhost:3900) | `pnpm --filter @techstore/webmcp dev` |

Tests listen on ports of their own, so most can run beside the servers above:
3310-3349 (`mcp-dummies`, gateway), 3400-3449 (`gate-checks`, `mcp-rag`, `mcp-techstore`),
3500-3599 (gateway, which therefore cannot run beside a gateway already on 3500),
3601 and 3610 (`gen-ui-lab` tests and bench), 3660 (Leptos renderer, the same as its harness), 3701 (`adaptive-ui`),
3751 (Phoenix renderer),
3800-3849 (`stream-ui-agui`, which takes any free one), 3860-3899 (`a2a-playground`),
3901, 3910-3916 and 3960 (`webmcp`). `pnpm test` runs one package at a time because some of
these overlap.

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
pnpm dev                               # web-react + the four APIs
```

Then open <http://localhost:4000>.

<details>
<summary>All dev and test commands</summary>

| Command | What it does |
| --- | --- |
| `pnpm dev` | `web-react` + `api-rest`, `api-trpc`, `api-graphql` and `api-grpc` |
| `pnpm dev:all` | The same, plus Solid, Svelte, Next, Leptos, vanilla, the compare page and `mcp-techstore` (not Phoenix, GPUI, the style lab or the experiments) |
| `pnpm dev:mcp` | `mcp-techstore` + the REST, tRPC, GraphQL and gRPC APIs |
| `pnpm dev:gateway` | `mcp-gateway`, its upstreams (`mcp-dummies`, `mcp-rag`, `mcp-techstore`) and the four APIs |
| `pnpm dev:dummies` / `pnpm dev:rag` | `mcp-dummies` / `mcp-rag` alone |
| `pnpm test` | The tests of every package that needs only Node or Chromium (`pnpm --filter e2e install:browsers` once). Seed the database first |
| `pnpm test:node` / `test:browser` / `test:native` | One of those groups; `native` is the Rust renderer (Rust, trunk and Chromium) |
| `pnpm build` / `pnpm lint` / `pnpm typecheck` / `pnpm clean` | Turbo pipelines across the workspace |
| `pnpm test:visual` | Playwright visual-regression run |
| `pnpm test:visual:update` | Re-record baseline screenshots |
| `pnpm parity` | Cross-app visual parity: styles, products and pixels vs the majority (`e2e/parity-report/`) |
| `pnpm a11y` | axe scan of each storefront page state plus a keyboard walk of the cart; what it cannot show is in [`e2e/README.md`](e2e/README.md) |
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
`apps/mcp-techstore` is an agent-facing consumer of the four APIs. It offers 12 tools
(including `compare_backends`, which compares latency, payload size and agreement
across REST/tRPC/GraphQL/gRPC), schema resources, a `/trace` view of raw JSON-RPC frames,
and an interactive cart panel (`show_cart`). Details in its
[README](apps/mcp-techstore/README.md).

### Agents and generated UI

Experiments beside the storefronts. None of them changes a storefront, calls a paid API or
needs a key; each README says what was and was not tested.

- **MCP servers and a gateway.** [`mcp-dummies`](apps/mcp-dummies/README.md) exercises the
  2026-07-28 protocol with a conformance suite; [`mcp-gateway`](apps/mcp-gateway/README.md),
  written by hand, puts them, `mcp-techstore` and `mcp-rag` behind one address with tool
  allow lists, traces (shown on the dashboard, with optional OTLP export) and optional PII
  redaction of tool results;
  [`gate-checks`](apps/gate-checks/README.md) runs contract, fuzz and protocol checks on them.
- **Retrieval.** [`mcp-rag`](apps/mcp-rag/README.md) searches this repository's docs and
  catalogue with a local embedding model, scored against a keyword baseline.
- **Agent to agent.** [`a2a-playground`](apps/a2a-playground/README.md) is three *scripted*
  agents (no model) that shop over A2A 1.0 and MCP. Nothing gets bought.
- **Streamed UI.** [`stream-ui`](packages/stream-ui/README.md) turns a stream of JSON
  operations into an interface as it arrives. It is drawn by
  [React](packages/stream-ui-react/README.md), [vanilla](packages/stream-ui-vanilla/README.md),
  [Solid](packages/stream-ui-solid/README.md) and [Svelte](packages/stream-ui-svelte/README.md)
  renderers, compared in [`gen-ui-lab`](apps/gen-ui-lab/README.md), and by
  [Leptos](packages/stream-ui-leptos/README.md) and [Phoenix](packages/stream-ui-phoenix/README.md)
  ports with their own parser and store. It can be carried over
  [AG-UI](packages/stream-ui-agui/README.md). The streams are recorded; no model has written one.
- **Adaptive layout.** [`adaptive-ui`](packages/adaptive-ui/README.md) changes a page's
  density from how it is read, by hand-tuned rules. Its accuracy has not been measured.
- **WebMCP.** [`webmcp`](packages/webmcp/README.md) offers the storefront's actions as
  browser tools, wired into every DOM storefront and loaded only where the browser has the
  API. It is tested against Chromium's flagged implementation; no agent has been tried on it.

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

Lines of source (TS/JS/Svelte/Rust/Elixir/CSS/HTML) per package, excluding lockfiles and vendored
assets, counted 2026-12-08. Packages added since are not in it:

| Package | Lines | | Package | Lines |
| --- | ---: | --- | --- | ---: |
| `web-phoenix` | 2,656 | | `web-svelte` | 605 |
| `web-react` | 2,499 | | `e2e` | 393 |
| `mcp-techstore` | 2,412 | | `packages/types` | 176 |
| `web-solid` | 710 | | `api-rest` | 96 |
| `web-leptos` | 604 | | `api-graphql` | 70 |
| `web-next` | 509 | | `api-trpc` | 50 |
| | | | `packages/db` | 37 |

About 11,400 lines in total, across 13 packages and 6 languages at that count. The three APIs listed are tiny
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

**Production builds** (2026-12-30, 7 rounds, `RUNS=7 pnpm bench:prod --aa`; times in ms):

| App | FCP | LCP | Products painted | Click until DOM settled | TBT | DOM mutation records per click |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `web-vanilla` | 52 (52–56) | 76 (72–92) | 103 (95–119) | 26 (18–30) | 0 | 12 |
| `web-svelte` | 56 (44–60) | 88 (88–112) | 116 (113–132) | 19 (17–35) | 0 | 9 |
| `web-solid` | 64 | 84 (80–88) | 118 (109–129) | 26 (19–43) | 0 | 8 |
| `web-leptos` | 32 (28–64) | 92 (88–92) | 119 (114–132) | 26 (22–32) | 0 | 12 |
| `web-phoenix` | 56 (52–92) | 84 (84–92) | 117 (111–121) | 34 (30–38) | 0 | 28 |
| `web-next` | 72 (60–80) | 80 (76–104) | 150 (140–172) | 26 (21–34) | 0 | 9 |
| `web-react` | 56 (52–60) | 108 (108–116) | 143 (136–150) | 24 (18–35) | 0 | 9 |
| `web-react` again (A/A) | 56 (56–64) | 116 (108–148) | 154 (143–169) | 24 (19–30) | 0 | 9 |

The 1-minute load average on this 8-core laptop was 2.9–3.8 throughout. The page calls went to an
api-rest on another port with a freshly seeded database (`API_URL`). An earlier run the same
day started at a load of 5.2 and rose to 17; "both runs" below means the two agree.

What survives overlap:

| Metric | Pairs that separate (`<` holds for every run; unlisted pairs do not) | Held in one run only |
| --- | --- | --- |
| FCP | svelte, react, vanilla < solid; vanilla < next | vanilla < next |
| LCP | vanilla, next, phoenix, solid, leptos < react | svelte < react (earlier run) |
| Products painted | vanilla, svelte, phoenix, solid, leptos < react, next | leptos < react, next |
| Click until DOM settled | none | next < phoenix (earlier run) |
| TBT | none | |
| INP | none | |

Overhead over the baseline (ms, ≈ = ranges overlap):

| App | FCP | LCP | Products painted | Click until DOM settled | TBT |
| --- | ---: | ---: | ---: | ---: | ---: |
| `web-react` | ≈ | +32 | +41 | ≈ | ≈ |
| `web-next` | +20 | ≈ | +48 | ≈ | ≈ |
| `web-phoenix` | ≈ | ≈ | ≈ | ≈ | ≈ |
| `web-leptos` | ≈ | ≈ | ≈ | ≈ | ≈ |
| `web-solid` | +12 | ≈ | ≈ | ≈ | ≈ |
| `web-svelte` | ≈ | ≈ | ≈ | ≈ | ≈ |

What this run supports, and what it does not:

- **On this page, click cost barely differs.** Median click times are 19–34 ms and no pair
  separates. Phoenix is the slowest median, its click being a server round trip.
- **Loading is where frameworks cost something.** React and Next.js paint products about 41 and
  48 ms after the baseline, and neither separates from the other. For Solid, Svelte, Leptos and
  Phoenix that gap is within the noise.
- **The noise floor moves.** React benched twice differed between medians by 11 ms for painted
  products in this run and 2 ms in the earlier one, and for a click by under 1 ms here and 5 ms
  there.
- **The mutation count measures records, not work.** One `MutationObserver` record can
  be a whole inserted subtree or one changed text node. The baseline patches three text
  nodes where React swaps a block, so it shows 12 records to React's 9 while doing less.
  The column is kept for the record, not for ranking
  ([#24](https://github.com/JFinchy/playground/issues/24)).

**What production buys each app** (dev server, then production build, same day, 2026-12-09;
React's row re-measured on 2026-12-30, after the split below):

| App | LCP | Click until DOM settled | TBT |
| --- | ---: | ---: | ---: |
| `web-solid` | 216 → 92 ms | 34 → 36 ms | 0 → 0 ms |
| `web-svelte` | 248 → 80 ms | 36 → 35 ms | 0 → 0 ms |
| `web-next` | 96 → 68 ms | 32 → 32 ms | 30 → 0 ms |
| `web-phoenix` | 84 → 68 ms | 45 → 47 ms | 0 → 0 ms |
| `web-leptos` | 168 → 84 ms | 52 → 42 ms | 14 → 0 ms |
| `web-react` | 204 → 108 ms | 29 → 24 ms | 0 → 0 ms |

What the numbers say (this table is medians only, so treat small gaps as noise):

- **Production mostly fixes loading, not clicks.** Bundling cuts Solid's and Svelte's LCP
  by about 3x, because their dev servers serve every module unbundled. Click cost barely
  moves, except for Leptos (release WASM).
- **React's blocking time was a bug.** A lab demo's 150 ms busy loop ran on every page
  load, and an earlier fix did not get it out of the entry chunk. With the demo loaded only
  by its own route, blocking time is 0. The dashboard, the Lab and the Apollo and tRPC
  clients have since been split out too. A React-only run on 2026-12-29 (7 rounds, medians
  in ms):

  | | FCP | LCP | Products painted | TBT | Entry chunk |
  | --- | ---: | ---: | ---: | ---: | ---: |
  | Before | 264 | 360 | 403 | 150 | 1,072 KB |
  | Only the loading demo lazy | 104 | 160 | 220 | 0 | 1,065 KB |
  | Full split | 72 | 148 | 188 | 0 | 408 KB |

  Most of the gain is the busy loop. The smaller chunk (126 KB gzip) takes about 30 ms more
  off first paint. The production, overhead and frame tables were measured again on
  2026-12-30, with the split in and a WebMCP loader added to the entry chunk (+427 B, 177 B gzipped). There
  React reads 56 / 108 / 143 ms for FCP, LCP and products painted, lower than the "Full split"
  row from the day before; the two are separate sessions and the difference was not looked into.
  The scaling table and the cart-store click times are still from before the split.
- **Leptos was slow because of its setup, not WASM.** It loaded the Tailwind Play CDN,
  which compiles CSS in the browser before the first paint, and rendered fake data after
  a 500 ms sleep. With build-time Tailwind and real API data (2026-12-09) its production
  LCP went from 1,548 ms to 84 ms.
- **Server rendering did not buy an earlier first paint here.** Next.js and Phoenix render on the
  server, yet on 2026-12-30 Next.js had the latest median FCP (72 ms) and Phoenix's (56 ms)
  equalled React's.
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
| `useSyncExternalStore` (no library) | 5 | 1 | 0.9 KB | 49 | 40 (33–42) |
| React Context | 6 | **6** | 1.0 KB | 84 | 41 (36–42) |
| TanStack Query | 7, in 3 commits | 1 | 1.2 KB ¹ | 67 | 43 (39–47) |
| Zustand | 5 | 1 | 1.9 KB | 52 | 35 (34–42) |
| Valtio | 5 | 1 | 3.1 KB | 49 | 40 (34–43) |
| Signals (`@preact/signals-react`) | 5 | 1 | 3.4 KB | 71 | 37 (34–42) |
| Jotai | 5 | 1 | 4.5 KB | 57 | 37 (31–42) |
| Redux Toolkit | 5 | 1 | 10.6 KB ² | 65 | 41 (33–49) |
| XState | 5 | 1 | 14.3 KB | 117 | 41 (33–42) |
| MobX | 5 | 1 | 14.5 KB | 74 | 35 (33–41) |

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
3 samples each; the page figures are 7 rounds, median (fastest–slowest). HMR is from saving a
style edit to seeing it, without a page reload (`pnpm style-lab` fails if the page reloads).

| Engine | CSS KB | JS KB | Total KB | Build, ms | HMR, ms | Rules added at runtime |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Tailwind 4 | 3.7 | 61.7 | 65.4 | 1,172 | 59 (56–131) | 0 |
| UnoCSS (`presetWind4`) | 3.8 | 61.7 | 65.5 | 1,426 | 148 (34–154) | 0 |
| Panda | 3.2 | 68.3 | 71.5 | 1,554 | 123 (70–161) | 0 |
| vanilla-extract | 2.7 | 61.0 | 63.7 | 1,406 | 164 (96–188) | 0 |
| StyleX | 3.4 | 62.0 | 65.4 | 1,340 | 175 (159–272) | 0 |
| CSS Modules | 3.0 | 61.4 | 64.4 | 1,087 | 137 (74–182) | 0 |
| Plain CSS | 2.8 | 62.7 | 65.5 | 1,042 | 133 (128–138) | 0 |
| Emotion (`@emotion/css`) | 1.3 ¹ | 68.4 | 69.7 | 1,084 | 54 (48–152) | 8 |

¹ The shared reset only; Emotion's own styles are in the JS.

At 5,000 cards:

| Engine | Products painted, ms | Blocking time, ms | Style recalc on first Add, ms | on first cart open, ms |
| --- | ---: | ---: | ---: | ---: |
| Tailwind 4 | 612 (594–620) | 335 (323–346) | 0.2 | 1.6 |
| UnoCSS | 602 (589–620) | 329 (320–344) | 0.2 | 1.0 |
| Panda | 624 (608–632) | 336 (325–343) | 0.1 | 0.6 |
| vanilla-extract | 590 (577–614) | 317 (307–333) | 0.1 | 0.8 |
| StyleX | 619 (614–672) | 349 (341–375) | 0.1 | 0.8 |
| CSS Modules | 600 (586–630) | 324 (310–341) | 0.1 | 1.4 |
| Plain CSS | 612 (581–628) | 333 (312–344) | 0.1 | 1.5 |
| Emotion | **720** (703–745) | **440** (429–446) | **9.5** | **10.8** |

- **Only runtime CSS-in-JS costs anything you could notice.** Emotion's first Add inserts
  the badge's rules, and the browser recalculates styles for the whole page: 9.4 ms and 6
  rules in a one-off check, then 0 ms and no rules on the second Add. It also paints later
  and blocks longer. This is `css()` called during render, which styles that depend on
  props need; static styles hoisted to module scope were not measured.
- **At 50 cards the differences are tiny.** Emotion's recalc on Add is above every engine but
  Tailwind (0.3 ms against 0.1–0.2), and it paints about 9 ms after CSS Modules.
- **Among the other seven, the choice is not a speed decision.** Their medians for painting
  5,000 cards are within 34 ms of each other, around 600, and the ranges overlap.
- **Panda is not free of runtime JavaScript:** `css()` turns style objects into class names
  in the browser, so it ships about 7 KB more than the others.
- **Every engine's median hot update is under 200 ms** (StyleX's slowest sample was 272).
  Three samples are too few to rank them,
  and Tailwind and UnoCSS are edited in a TypeScript class list where the others are edited
  in a style file.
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

Production build, localhost, images stubbed, headless Chromium with WebGPU, 2026-12-30,
7 rounds, median (fastest–slowest), 1-minute load average 3.7–6.9. Frames are about 8 ms apart.

| App | Products on screen, ms | Press to badge on screen, ms |
| --- | ---: | ---: |
| `web-vanilla` | 57 (54–69) | 18 (9–21) |
| `web-phoenix` | 59 (56–66) | 25 (20–26) |
| `web-next` | 67 (66–97) | 18 (12–21) |
| `web-solid` | 67 (65–72) | 16 (15–19) |
| `web-svelte` | 69 (67–80) | 16 (14–20) |
| `web-leptos` | 70 (66–78) | 20 (16–24) |
| `web-react` | 104 (101–114) | 18 (12–20) |
| `web-gpui` | 187 (181–195) | 18 (16–23) |

- **On screen, React and GPUI are behind.** Every DOM storefront but React paints products before
  React does, React before GPUI, and Phoenix also before Svelte, Next.js and Leptos.
- **Two pairs separate on a press:** Solid's and Svelte's badges appear sooner than Phoenix's,
  whose click is a server round trip. No other pair does, canvas or DOM.
- **GPUI's cost is the start**: it compiles 8.7 MB of WASM (3.4 MB gzip, a download
  localhost hides) and sets up the GPU before it can draw. Without WebGPU it took about 1.4 s
  (2026-12-29, not measured again).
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
| `web-react` | 4.2 / 3.8 / 3.3 | 160 / 228 / 964 | 29.3 / 35.2 / 66.4 |
| `web-solid` | 4.1 / 2.9 / 2.9 | 84 / 139 / 736 | 33.6 / 34 / 62.4 |
| `web-svelte` | 4.9 / 3.8 / 5.8 | 95.2 / 133 / 582 | 36.2 / 28.5 / 52.6 |
| `web-next` | 14.8 / 37 / 244 | 134 / 212 / 928 | 29 / 34.7 / 70.9 |
| `web-leptos` | 2.8 / 2.5 / 2.5 | 90.4 / 154 / 825 | 29.2 / 34.6 / 61.8 |
| `web-phoenix` | 5.4 / 11.8 / 67.1 | 105 / 218 / 843 | 44.4 / 66.6 / 359 |
| `web-vanilla` | 3.2 / 3.3 / 3 | 78.1 / 120 / 594 | 29.7 / 27.5 / 56.5 |

React's click at 5,000 cards was 225 ms on 2026-12-11 and is 66.4 ms now. The framework did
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
| `web-react` | -0.05 (-0.13–0.01); 0.25 | 0.39 (0.38–0.41); 0.89 | 0.18 (0.07–0.19); 0.86 |
| `web-solid` | -0.01 (-0.17–0.10); 0.70 | 0.47 (0.43–0.49); 0.91 | 0.13 (0.09–0.17); 0.67 |
| `web-svelte` | -0.00 (-0.04–0.18); 0.08 | 0.39 (0.38–0.40); 0.87 | 0.09 (-0.00–0.12); 0.39 |
| `web-next` | 0.61 (0.54–0.63); 0.96 | 0.42 (0.41–0.42); 0.91 | 0.19 (0.16–0.20); 0.89 |
| `web-leptos` | -0.02 (-0.06–0.03); 0.75 | 0.48 (0.47–0.53); 0.92 | 0.14 (0.11–0.21); 0.69 |
| `web-phoenix` | 0.54 (0.52–0.64); 0.95 | 0.45 (0.45–0.46); 0.97 | 0.45 (0.43–0.47); 0.90 |
| `web-vanilla` | 0.01 (-0.14–0.13); 0.75 | 0.44 (0.42–0.48); 0.90 | 0.12 (0.07–0.15); 0.63 |

**No framework grew faster than linear in this run:** every fitted slope, including the ends
of the per-round ranges, is below 1. The steepest median slopes are Next.js response (0.61),
Phoenix response (0.54), Leptos products-painted (0.48), and Solid products-painted (0.47). At
5,000 cards the largest medians are Next.js response (244 ms), React products-painted
(964 ms), and Phoenix click (359 ms). A slope below 1 does not mean large pages are
cheap: fixed startup costs at 50 cards lower the fitted slope, while absolute costs still rise
substantially.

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

### Where each app loses, and what the numbers do not show

Only measured losses are listed. "Loading run" is the production table above (2026-12-30),
"frames" is `pnpm bench:frames` (same day), "scaling" is the 2026-12-29 table and "bundle" the
2026-12-08 one; the last two were not measured again.

| App | Where it loses | From |
| --- | --- | --- |
| `web-react` | Paints products 41 ms and LCP 32 ms after the no-framework baseline. On screen at 104 ms, behind every other DOM storefront. Slowest median to paint 5,000 cards (964 ms). Largest in the bundle table (309 KB gzip, with the Lab and dashboard in it). | loading run, frames, scaling, bundle |
| `web-next` | Paints products 48 ms and FCP 20 ms after the baseline. Its first byte takes 15 ms against 2.5–6.3 ms elsewhere, a gap that held in both runs (TTFB is not in the table above), and 244 ms at 5,000 cards. 240 KB gzip. | loading run, scaling, bundle |
| `web-solid` | First paint 12 ms after the baseline, and after React and Svelte too. | loading run |
| `web-svelte` | Little: its first byte is later than React's (6.3 against 2.5 ms, both runs), and Phoenix gets products on screen sooner (59 against 69 ms). | loading run, frames |
| `web-leptos` | No timing separates behind the baseline. It ships more: the WASM alone is 226 KB gzip today, against 39 KB for all of Solid in the bundle table. Phoenix gets products on screen sooner (59 against 70 ms). | loading run, frames, bundle |
| `web-phoenix` | Every click is a server round trip. At about 50 cards that costs little on localhost (25 ms to the badge on screen, behind Solid's and Svelte's 16). At 5,000 cards a click takes 359 ms where the others take 53–71. | frames, scaling |
| `web-vanilla` | No timing in the tables separates it behind a framework. It records more DOM mutations (12) than four of them while doing less work. What hand-written updates cost to write was not measured. | loading run |
| `web-gpui` | Last to put products on screen (187 ms), with 8.7 MB of WASM (3.4 MB gzip). It has no accessibility tree, which is a [separate check](e2e/README.md#web-gpui-has-no-accessibility-tree), not a benchmark. | frames |

Inside one framework, the choices that showed: React Context re-runs six components on every
timer tick where the other nine stores re-run one ([cart stores](#react-cart-stores-pnpm-benchprod---strategies)),
and Emotion is the slowest styling engine at 5,000 cards, 720 ms against 590–624
([styling engines](#styling-engines-pnpm-style-lab)).

The streamed-UI renderers are a separate measurement ([`gen-ui-lab`](apps/gen-ui-lab/README.md#results-2026-12-30)):
React reaches a first usable control later than Solid, Svelte inserts the most DOM nodes, and
all four shift the layout equally (CLS 0.133) on the large stream.

**What the numbers do not show**

- **A real network.** Everything is localhost with no throttling, so bytes and round trips cost
  almost nothing. That flatters the large bundles and Phoenix most. By how much was not measured.
- **Other machines and browsers.** One Apple M1 Pro, headless Chromium, and no CPU throttling for
  the storefronts. No Safari, Firefox or phone.
- **More than one flow.** A cold load of the home page with images stubbed, then one press on the
  first Add button. Not navigation, the product page, typing, the cart drawer or a long session.
- **Memory and server cost.** Chrome's heap figure is too coarse to compare (9.5 MB in every
  app). Nothing measures what Next.js or Phoenix cost the server, or how either behaves with
  many visitors.
- **Small differences.** Seven runs (five for scaling) and a no-overlap rule, not confidence
  intervals. Some separations showed in only one of the two loading runs (third column above),
  and the frame bench ran once.
- **Other days.** Compare within one run. The 2026-12-29 loading table that this one replaced
  (in git history) had click medians of 40–48 ms; today's are 19–34, with Phoenix no longer
  apart from the baseline. Why was not looked into.
- **A fair contest.** The apps are not feature-equivalent, `web-react` carries the Lab, the
  dashboard and ten stores, one author wrote all of them, and React's markup is the parity
  reference.
- **Not measured at all.** Build time, developer experience, and the Leptos and Phoenix
  streamed-UI renderers, whose numbers would not be comparable with the other four. No stream
  came from a model.

## Project structure

```text
apps/
  api-rest/  api-trpc/  api-graphql/    # three APIs over one schema
  api-grpc/                              # the same data over Connect, gRPC and gRPC-Web
  mcp-techstore/                         # MCP server for LLM clients
  mcp-dummies/  mcp-gateway/  mcp-rag/   # fake MCP servers, a gateway, retrieval
  gate-checks/                           # contract, fuzz and protocol checks of those
  a2a-playground/                        # scripted agents over A2A and MCP
  gen-ui-lab/                            # replays streamed UIs into four renderers
  web-react/  web-solid/  web-svelte/    # Vite / SvelteKit frontends
  web-next/  web-leptos/  web-phoenix/   # Next.js, Rust/WASM, Elixir
  web-vanilla/  web-gpui/                # no-framework baseline; canvas-only Rust
  web-compare/                           # six storefronts side by side, driven together
  style-lab/                             # one storefront, eight styling engines
packages/
  db/                                    # Prisma schema (SQLite) + seed
  devtools/                              # shared DOM-update overlay + metrics HUD
  types/                                 # Zod schemas + Web Vitals tracker
  stream-ui/                             # streamed UI format, parser and store
  stream-ui-react/  stream-ui-vanilla/   # its renderers
  stream-ui-solid/  stream-ui-svelte/    # two more
  stream-ui-leptos/                      # parser, store and renderer ported to Rust
  stream-ui-phoenix/                     # the same in Elixir, on LiveView
  stream-ui-agui/                        # streamed UI over AG-UI
  adaptive-ui/                           # layout density from reading behaviour
  webmcp/                                # storefront actions as WebMCP tools
e2e/                                     # visual, parity, behaviour and bench harness
docs/                                    # ROADMAP.md, CHALLENGES.md, PRD.md
manual-testing-inbox/                    # what still needs a human click-through
vendor/                                  # gate, installed from tarballs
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
- [x] CI: builds, lints, type checks and tests on each pull request and push to `main`
- [x] Connect-RPC API, MCP gateway and retrieval, A2A agents, streamed-UI renderers
- [x] WebMCP wired into the storefronts; the Leptos and Phoenix renderers in `gen-ui-lab`
- [ ] Gauntlet feature parity in Solid, Next.js and Svelte
- [ ] `web-leptos` on real API data instead of mock products
- [x] Automated benchmark runner (`pnpm bench`)
- [x] Production-mode benchmark (`pnpm bench:prod`)
- [ ] Benchmark challenges: Stock Tsunami, Offline-First Sync, PC Builder, SSR checkout, WASM Cruncher

**Backlog:** Next.js 16.5's experimental Go route handlers (`route.go`), TypeScript 7,
committed visual baselines, and more. See the
[backlog in the roadmap](docs/ROADMAP.md#backlog).
