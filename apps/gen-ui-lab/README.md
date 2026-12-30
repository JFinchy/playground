# gen-ui-lab

Replays the recorded streams of [`@techstore/stream-ui`](../../packages/stream-ui/README.md)
into the [React](../../packages/stream-ui-react/README.md),
[vanilla](../../packages/stream-ui-vanilla/README.md),
[Solid](../../packages/stream-ui-solid/README.md) or
[Svelte](../../packages/stream-ui-svelte/README.md) renderer, and measures them.

```bash
pnpm --filter gen-ui-lab dev      # http://localhost:3600
pnpm --filter gen-ui-lab test     # unit tests, then Playwright on port 3601
pnpm --filter gen-ui-lab bench    # builds, serves on port 3610, prints a table
```

The browser tests and bench need Chromium once: `pnpm --filter e2e install:browsers`.

| Parameter | Values (default first) |
| --- | --- |
| `renderer` | `react`, `vanilla`, `solid`, `svelte` |
| `fixture` | `product-advisor`, `sales-dashboard`, `messy`, `stress-catalog` |
| `speed` | `1`, `0.25`, `0.5`, `2`, `4`, `max` (also the **Speed** control, which applies mid-replay) |
| `autoplay` | `0` delivers nothing until a test does, through `window.lab` |

Only the chosen renderer's code is loaded. Stream content is data: the lab hears of a pressed
button through `ui.onInteraction`, compares its `action` with the names it knows, shows it in the
header, and never runs it.

## Tests

In headless Chromium, against the dev server, failing on any console error or warning:

- Each renderer has the same DOM semantics (tags, classes, ARIA, control state, text) as React
  at checkpoints through every fixture, and identical pixels in the first screen at the end.
- Six seeded streams of random operations: each renderer matches React, and one mounted
  afterwards draws what the patched one shows.
- A slider or select changed mid-stream keeps its value; a focused control keeps focus.
- A failed, cancelled or truncated screen says so, and a reply updates a finished one in place.
- Hostile input draws as text and runs nothing.

## Bench

`pnpm --filter gen-ui-lab bench -- --rounds 4 --throttle 4 --fixtures stress-catalog --renderers react,solid`

Each round runs each renderer, in a balanced order, in a fresh context on a production build:
once untouched (first control, stream duration, CLS, long tasks, DOM mutations) and once with a
key pressed about every 100 ms (latency). The verdict column names a renderer as lower than
another only when their two ranges do not overlap. Results are also written to
`bench-results/` (ignored by git).

- **First usable control, from its data arriving** is the renderer's share: from the chunk
  that brings the first control to the first frame after it is in the DOM.
- **Interaction latency** is from the key event to the first task after the next frame.
  **INP** comes from the Event Timing API, which reports in 8 ms steps and nothing under 16 ms.
- **DOM mutation records** and **DOM nodes added** count how each renderer happens to write;
  fewer is not by itself faster.

### Results, 2026-12-29

Indicative only: an Apple M1 Pro (8 cores) shared with other work, headless Chromium 151.
Eight rounds at 1x CPU throttle (load average 20 falling to 8) and four at 4x (load 8 to 9).

- **Speed: no renderer is consistently faster.** Long tasks, blocking time, interaction latency
  and INP had overlapping ranges for every pair, on both fixtures at both throttles. The few
  timings that did not overlap (first control from navigation, CLS, one 4x time to first control
  from data) did not repeat across fixtures and throttles, and with this many comparisons some
  are expected by chance.
- **DOM mutation records on `stress-catalog`: Solid makes the fewest** (4,345), then React
  (5,385), Svelte (7,029) and vanilla (7,623). On `product-advisor`: Solid and React 48, vanilla
  53, Svelte 91.
- **Svelte inserts more nodes** (6,861 against 4,144 on `stress-catalog`). The elements are the
  same as React's and Solid's; the rest are the comment and empty text nodes that mark where its
  blocks are.
- At 4x, none keeps up with `stress-catalog`: its 12 s of stream took 16–28 s.
- `stress-catalog` has a CLS of about 0.13 in all four, because the table at its top keeps
  growing.
