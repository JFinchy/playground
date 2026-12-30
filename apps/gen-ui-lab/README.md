# gen-ui-lab

Replays the recorded streams of [`@techstore/stream-ui`](../../packages/stream-ui/README.md)
into the [React](../../packages/stream-ui-react/README.md) or
[vanilla](../../packages/stream-ui-vanilla/README.md) renderer, and measures them.

```bash
pnpm --filter gen-ui-lab dev      # http://localhost:3600
pnpm --filter gen-ui-lab test     # unit tests, then Playwright on port 3601
pnpm --filter gen-ui-lab bench    # builds, serves on port 3610, prints a table
```

The browser tests and bench need Chromium once: `pnpm --filter e2e install:browsers`.

| Parameter | Values (default first) |
| --- | --- |
| `renderer` | `react`, `vanilla` |
| `fixture` | `product-advisor`, `sales-dashboard`, `messy`, `stress-catalog` |
| `speed` | `1`, `0.25`, `0.5`, `2`, `4`, `max` (also the **Speed** control, which applies mid-replay) |
| `autoplay` | `0` delivers nothing until a test does, through `window.lab` |

Only the chosen renderer's code is loaded. Stream content is data: the lab hears of a pressed
button through `ui.onInteraction`, compares its `action` with the names it knows, shows it in the
header, and never runs it.

## Tests

In headless Chromium, against the dev server, failing on any console error or warning:

- Both renderers have the same DOM semantics (tags, classes, ARIA, control state, text) at
  checkpoints through every fixture, and identical pixels in the first screen at the end.
- Six seeded streams of random operations: the renderers match each other, and a renderer
  mounted afterwards draws what the patched one shows.
- A slider or select changed mid-stream keeps its value; a focused control keeps focus.
- A failed, cancelled or truncated screen says so, and a reply updates a finished one in place.
- Hostile input draws as text and runs nothing.

## Bench

`pnpm --filter gen-ui-lab bench -- --rounds 6 --throttle 4 --fixtures stress-catalog`

Each round runs each renderer in alternating order, in a fresh context on a production
build: once untouched (first control, stream duration, CLS, long tasks, DOM mutations) and
once with a key pressed about every 100 ms (latency). A difference is called only when the
two ranges do not overlap. Results are also written to `bench-results/` (ignored by git).

- **First usable control, from its data arriving** is the renderer's share: from the chunk
  that brings the first control to the first frame after it is in the DOM.
- **Interaction latency** is from the key event to the first task after the next frame.
  **INP** comes from the Event Timing API, which reports in 8 ms steps and nothing under 16 ms.
- **DOM mutation records** count how each renderer happens to write; fewer is not by itself
  faster.

### Results, 2026-12-29

Indicative only: an Apple M1 Pro shared with other work (load average 25–29 on 8 cores),
six rounds, headless Chromium 151, at 1x and 4x CPU throttle.

- **Speed: no difference shown.** Render time for the first control, long tasks, blocking
  time, interaction latency, INP and CLS all had overlapping ranges, on both fixtures at both
  throttles. The one timing that did not overlap was navigation to first control on
  `product-advisor` at 1x (React 1188–1211 ms, vanilla 1172–1185 ms), which overlapped at 4x.
- **DOM mutation records: React makes fewer** (47 against 52 on `product-advisor`, 5,376
  against 7,608 on `stress-catalog`), for the same number of nodes added. Vanilla toggles
  `hidden` on parts it keeps, where React inserts them.
- At 4x, neither keeps up with `stress-catalog`: its 12 s of stream took 18–27 s.
- `stress-catalog` has a CLS of about 0.14 in both, because the table at its top keeps growing.
