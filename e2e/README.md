# e2e: visual regression and parity

Three tools here, answering three different questions.

**`tests/visual.spec.ts`: per-app baselines.** Each app is diffed against *its own*
stored screenshot. Answers **"did this app's appearance change?"** This is the gate.

**`scripts/parity.ts` (`pnpm parity`): cross-app parity.** Answers **"do the seven apps
look like the same store?"** For each running app it captures the home page and the
first product's detail page (1280x900, product images stubbed) and checks:

- **Styles:** computed styles of the parts every storefront shares (page, header, logo,
  grid, product card, image, title, price, Add button; on the detail page the panel,
  back link, title, price, image, strategy note and Add to Cart, as `detail.*`), each
  compared with the value
  most apps render. No single app is declared correct; the odd one out is flagged.
  Colors are compared as rendered RGB, so Tailwind 4's `oklch` and UnoCSS's `rgb`
  spellings of one color agree, and sizes within 2px match.
- **Content:** product count and order.
- **Identity:** each app names itself in the logo, so two identical logos mean two ports
  serve the same app (for example a stale Vite on `[::1]:4003` shadowing Next.js on
  `0.0.0.0:4003`, which Chromium reaches first). That fails `--check`.
- **Pixels:** the first screen of each page diffed against a reference app (the one closest to the
  majority, or `PARITY_REF=web-next`), with a diff image per app.

It prints a summary and writes `parity-report/index.html` (style matrix, screenshots,
diff images) and `parity.json`. `pnpm parity --check` exits 1 on any difference. As of
2026-12-10 all seven apps pass it (the six frameworks plus the `web-vanilla` baseline).

`pnpm parity --prod --check` builds and serves each app's production build first (the
same commands as `pnpm bench:prod`, from `apps.ts`), then stops them; an app that fails
to build or start fails the check. This is what CI's **Visual parity** job runs, after
seeding the database and starting api-rest. The report is uploaded as the job's
`parity-report` artifact.

All seven apps style with Tailwind-compatible utilities (Tailwind 4 in React, Next and vanilla,
UnoCSS `presetWind4` in Solid and Svelte, Tailwind 4 in Leptos and Phoenix), so
near-identical output is a reachable target. Note that one class name can still render
differently: Tailwind 4 changed the default palette (`blue-600` is `rgb(21,93,252)`),
while UnoCSS's `preset-uno` keeps Tailwind 3's (`rgb(37,99,235)`).

**`scripts/contact-sheet.ts`: the side-by-side image.** Tiles every app's home page
into one picture for eyeballing. For a live, interactive version, use `web-compare`
(<http://localhost:4006>).

## React cart stores

web-react's cart runs on one of ten stores, chosen with `?strategy=`
(`apps/web-react/src/cart`).

```sh
pnpm behaviour --prod                  # same behaviour from every storefront (CI runs this)
pnpm strategies --prod                 # same behaviour from every store (CI runs this)
RUNS=7 pnpm bench:prod --strategies    # one subject per store, plus React render counts
STRATEGIES=context,xstate pnpm bench:prod --strategies
pnpm --filter web-react store-sizes    # each store plus its library, gzipped
```

Render and commit counts come from a stand-in for the React DevTools hook
(`react-renders.ts`): `<Profiler>` reports nothing in production builds, but react-dom
still calls the hook after every commit. They are taken on untimed visits, so walking the
fiber tree never affects a timing. Store runs are saved to `bench-results/` and not posted
to the Dashboard, which would average them all into one "react".

## Canvas apps (`web-gpui`)

A canvas app has no DOM, so it is not in `APPS` (`CANVAS_APPS` instead) and two
screen-based tools cover it. Both need `api-rest` on :3001, build and serve the apps
themselves, and need GPUI's toolchain (`apps/web-gpui/README.md`). Neither runs in CI:
they need a GPU adapter and a release build.

```sh
pnpm parity:canvas --check                             # web-gpui against web-vanilla
pnpm bench:frames                                      # every app, DOM and canvas
APPS=web-vanilla,web-gpui RUNS=3 pnpm bench:frames
```

**Canvas parity** compares screenshots of the home page, the open cart and a product page
after averaging 8x8 blocks, so GPUI's different font and rasteriser wash out and layout
and colour differences stay. Up to 1.5% of blocks may differ (report in
`parity-report/canvas/`). Text alone reaches 0.9%; its first run scored 2.4% on the
product page, where GPUI had two lines of layout wrong.

**Frame metrics** are read from Chrome's screencast. `screen.ts` holds the shared points:
the storefronts' grids line up, so one coordinate is the first Add button everywhere.

## Style lab

`apps/style-lab` is one storefront built once per styling engine (`engines.json`).

```sh
pnpm style-lab --check                              # every engine must match Tailwind (CI)
pnpm style-lab                                      # plus bytes, build, HMR and runtime cost
ENGINES=panda,emotion RUNS=3 COUNTS=50 pnpm style-lab
```

Both need `api-rest` on :3001. The harness builds and serves each engine on ports
4010–4017 and uses 4009 for the HMR dev server; the HMR step edits a style source file and
restores it. Styles are written once in `apps/style-lab/src/spec.ts`; run
`pnpm --filter style-lab generate` after changing it (lint fails if the output is stale).

## Scaling benchmark

From the repo root, with `api-rest` running:

```sh
RUNS=5 COUNTS=50,500,5000 pnpm bench:prod --scaling
```

This builds and starts every DOM storefront, then stops it afterward. `COUNTS` defaults to
`50,500,5000` (unique integers from 1 through 5,000), `RUNS` defaults to 5, and `APPS` can
select a subset. Scaling visits use independent seeded permutations; set
`SCALING_ORDER_SEED` to an unsigned 32-bit integer to choose and reproduce an order. The seed
is recorded in the JSON. `--aa` and `--scaling` are mutually exclusive. Timestamped JSON and SVG land in `e2e/bench-results/`.

The primary metrics are:

- **TTFB:** response timing from the browser's navigation entry.
- **ProductsPaint:** navigation start until exactly N Add buttons and two valid product links
  per card exist, larger grids retain the original IDs, and the committed grid reaches a
  following double-`requestAnimationFrame` paint. Navigation starts at `commit`; this mark is
  taken before waiting for Load so SSR and CSR grids use the same milestone.
- **Click to last DOM mutation:** a click on Add until the final mutation after a 150 ms quiet
  window. This is not a confirmed paint timestamp. The click must also increase the numeric
  cart badge, and idle/settling caps fail the sample instead of fabricating a value.

Load, LCP and the other audit metrics remain in the JSON as secondary measurements. Tables
show each metric's sample count. Incomplete subjects are excluded from same-count rankings;
failed rounds keep their slots, and exponents require every requested count in every round.
The log–log SVG breaks lines at missing counts, uses hollow markers for partial samples, and
repeats vanilla as a dashed baseline. The root README contains the published full-run results.

Run the pure scaling/report/parser tests with `pnpm --filter e2e test`.

## Ports

| App | Port | Notes |
| --- | --- | --- |
| web-react | 4000 | |
| web-solid | 4001 | |
| web-svelte | 4002 | |
| web-next | 4003 | Compiles routes lazily on first request |
| web-leptos | 4004 | Rust/WASM — a cold build takes minutes |
| web-phoenix | 4005 | Moved off 4000, which web-react already owns |

Several apps fetch products from `api-rest` on :3001, so start the backends too:

```sh
pnpm dev:mcp      # from the repo root — api-rest, api-trpc, api-graphql, mcp
```

## Running

```sh
pnpm --filter e2e install:browsers      # once
pnpm --filter e2e test:visual           # all apps
APPS=web-react pnpm --filter e2e test:visual
pnpm --filter e2e test:visual:update    # accept current rendering as baseline
pnpm --filter e2e contact-sheet         # tiled side-by-side
pnpm parity                             # cross-app parity report (from the repo root)
pnpm --filter e2e report                # open the HTML report
```

`APPS=` narrows both the test run *and* which servers Playwright starts — worth using,
since otherwise a cold run pays web-leptos's Rust compile.

Playwright starts any app that isn't already up (`reuseExistingServer: true`), so if you
already have a dev stack running it will attach to it instead.

Baselines live in `tests/__screenshots__/`. **Commit them** — a baseline that isn't in git
compares against nothing.

## What makes the baselines stable

Screenshots are worthless if they change for reasons unrelated to your code. `stabilize.ts`
handles the three sources of drift here:

1. **Remote images.** Products use `picsum.photos/seed/N/200/200`. The content is
   deterministic but the *request* is live — so a baseline would depend on picsum being
   reachable and on when each image decoded. Every picsum request is stubbed with a flat
   SVG, making capture fully offline.
2. **Animation and transition.** All are disabled via injected CSS. A capture taken
   mid-transition differs from one taken after it, and neither is more correct.
3. **Live counters.** `web-react`'s header renders a re-render count that changes between
   runs; it is masked via `mask` in `apps.ts`. Add a selector there if you hit another.

Fonts and in-flight images are awaited before capture. `maxDiffPixelRatio: 0.01` absorbs
subpixel text rendering differences — zero tolerance produces failures that mean nothing.

## Adding an app or a route

Everything is driven by `apps.ts` — the config, the spec, and the contact sheet all read
that one list, so they cannot drift. Add an entry, or push a path onto an existing
`routes` array, then run with `--update-snapshots` to record the baseline.

## Notes

- **Chromium only.** Cross-browser rendering differences would need separate baselines per
  browser; that is a real thing to want, but it triples the snapshot count and is not what
  this harness is for yet.
- **`tsconfig.json` here does not extend the root.** It uses `moduleResolution: bundler`,
  which matches how Playwright resolves and sidesteps the root config's `baseUrl` (removed
  in TypeScript 7) and its extensionless-import convention.
- **`/` and `/product/:id` exist in every app.** The visual-regression spec captures only
  the routes `apps.ts` lists; parity visits the product page on its own, using the
  API's first product.
