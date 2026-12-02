# e2e — visual regression

Two things live here, answering two different questions.

**`tests/visual.spec.ts` — per-app baselines.** Each app is diffed against *its own*
stored screenshot. Answers **"did this app's appearance change?"** This is the gate.

**`scripts/contact-sheet.ts` — the side-by-side.** Tiles every app's home page into one
image. Answers **"do these still look like the same store?"** This is not a gate; it's for
looking.

> **Why there is no cross-app pixel diff.** By design every app uses a different styling
> engine — Tailwind, Panda CSS, UnoCSS, CSS Modules, daisyUI. A daisyUI button will never
> be pixel-identical to a raw Tailwind one. A cross-app diff would fail on differences you
> chose on purpose, so the comparison is left to your eyes via the contact sheet.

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
- **Only `/` is guaranteed.** Per the roadmap, product detail and cart routes are not
  implemented in every app yet. `apps.ts` lists extra routes only where they exist.
