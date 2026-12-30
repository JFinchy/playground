# gen-ui-lab

Replays the recorded streams of [`@techstore/stream-ui`](../../packages/stream-ui/README.md)
into the [React](../../packages/stream-ui-react/README.md),
[vanilla](../../packages/stream-ui-vanilla/README.md),
[Solid](../../packages/stream-ui-solid/README.md) or
[Svelte](../../packages/stream-ui-svelte/README.md) renderer, and measures them. The
[Leptos](../../packages/stream-ui-leptos/README.md) and
[Phoenix](../../packages/stream-ui-phoenix/README.md) renderers can be chosen too, but are
[hosted differently and not measured](#leptos-and-phoenix).

```bash
pnpm --filter gen-ui-lab dev          # http://localhost:3600
pnpm --filter gen-ui-lab test         # unit tests, then Playwright on port 3601
pnpm --filter gen-ui-lab test:native  # the real Leptos and Phoenix harnesses (ports 3602, 3662, 3752)
pnpm --filter gen-ui-lab bench        # builds, serves on port 3610, prints a table
```

The browser tests and bench need Chromium once: `pnpm --filter e2e install:browsers`.

| Parameter | Values (default first) |
| --- | --- |
| `renderer` | `react`, `vanilla`, `solid`, `svelte`, `leptos`, `phoenix` |
| `fixture` | `product-advisor`, `sales-dashboard`, `messy`, `stress-catalog` |
| `speed` | `1`, `0.25`, `0.5`, `2`, `4`, `max` (also the **Speed** control, which applies mid-replay) |
| `autoplay` | `0` delivers nothing until a test does, through `window.lab` |

`window.lab` is there for the four JavaScript renderers only. Only the chosen renderer's code is loaded. Stream content is data: the lab hears of a pressed
button through `ui.onInteraction`, compares its `action` with the names it knows, shows it in the
header, and never runs it.

## Leptos and Phoenix

The other four are JavaScript modules that draw a TypeScript store the lab makes. These two keep
stores of their own (Rust in WebAssembly; Elixir in a server process), so the lab cannot hand
them that object. Instead it shows each one's own harness in a frame and drives it with the lab's
controls: Fixture, Speed (mid-replay, without starting over), Replay, the status line and the
pressed action. The two pages talk by `postMessage`; [`src/embed.ts`](src/embed.ts) has the
protocol.

Each harness is a program of its own that the lab does not start. To have all three:

```bash
pnpm --parallel --filter gen-ui-lab --filter @techstore/stream-ui-leptos --filter @techstore/stream-ui-phoenix dev
```

Leptos needs Rust and trunk and listens on 3660; Phoenix needs Elixir and listens on 3750. While
one is not running, the lab says so with the command that starts it, and shows it once it answers.
Without either toolchain the lab builds, runs and is tested as before, with the four JavaScript
renderers. `LEPTOS_HARNESS_PORT` and `PHOENIX_HARNESS_PORT`, read by `vite.config.ts`, move where
the lab looks.

**Their metrics are not comparable with the other four's, and the lab does not measure them.**
The page says so, `bench` refuses `--renderers leptos` or `phoenix`, and no table holds both.
Each has its own parser, store and replay timer; the lab has no mark for when a chunk reached
their stores, which "first usable control, from its data arriving" needs; and Phoenix's chunks and
inputs cross a socket, so its timings are of a server and a connection as much as of a renderer.

## Tests

In headless Chromium, against the dev server, failing on any console error or warning:

- Each renderer has the same DOM semantics (tags, classes, ARIA, control state, text) as React
  at checkpoints through every fixture, and identical pixels in the first screen at the end.
- Six seeded streams of random operations: each renderer matches React, and one mounted
  afterwards draws what the patched one shows.
- A slider or select changed mid-stream keeps its value; a focused control keeps focus.
- A failed, cancelled or truncated screen says so, and a reply updates a finished one in place.
- Hostile input draws as text and runs nothing.
- Against a stand-in harness, so without Rust or Elixir (`tests/embedded.spec.ts`): the lab's
  half of hosting Leptos and Phoenix.

`test:native` (`native/`) puts the lab in front of the real harnesses: each draws what React
draws from the same recording, and answers the lab's controls; axe finds nothing in the page and
its frame. A renderer whose toolchain is missing is skipped, loudly; `REQUIRE_RUST=1` or
`REQUIRE_ELIXIR=1` makes that a failure. `pnpm test:native` at the root runs it with the other
toolchain tests.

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

### Results, 2026-12-30

`pnpm --filter gen-ui-lab bench`, and again with `--throttle 4`: eight rounds each, production
build, headless Chromium 151, an Apple M1 Pro. The 1-minute load average was 2.2–6.6 at 1x and
2.1–6.0 at 4x. (The script heads every report "indicative only", quiet machine or not.)
Median (fastest–slowest), times in ms.

| `product-advisor` | React | Vanilla | Solid | Svelte |
| --- | ---: | ---: | ---: | ---: |
| First usable control from navigation, 1x | 1229 (1227–1289) | 1213 (1209–1236) | 1215 (1212–1217) | 1220 (1214–1222) |
| the same, 4x | 1326 (1314–1516) | 1288 (1272–1295) | 1294 (1285–1299) | 1302 (1298–1312) |
| First usable control from its data, 1x / 4x | 7.8 / 16 | 8.8 / 14 | 9.4 / 16 | 8.1 / 16 |
| Key latency, median, 1x / 4x | 2.4 / 4.0 | 1.9 / 3.5 | 2.3 / 3.7 | 2.5 / 3.8 |
| CLS | 0.016 | 0.016 | 0.016 | 0.016 |
| DOM mutation records / nodes added | 48 / 34 | 53 / 34 | 48 / 35 | 91 / 77 |

| `stress-catalog` | React | Vanilla | Solid | Svelte |
| --- | ---: | ---: | ---: | ---: |
| First usable control from navigation, 1x | 65 (64–68) | 52 (50–57) | 54 (52–54) | 60 (57–66) |
| the same, 4x | 216 (197–228) | 178 (135–184) | 185 (167–190) | 189 (181–200) |
| First usable control from its data, 1x / 4x | 6.7 / 25 | 2.8 / 26 | 4.2 / 27 | 4.1 / 26 |
| Stream duration, s, 1x / 4x | 11.9 / 17.5 | 11.9 / 17.3 | 11.9 / 17.3 | 11.9 / 17.7 |
| Long tasks, 4x (none at 1x) | 3.5 (1–7) | 2 (1–4) | 1 (0–6) | 4 (2–7) |
| Blocking time over 50 ms, 4x | 11 (0–80) | 6 (2–13) | 3.5 (0–24) | 13 (2–32) |
| Key latency, median, 1x | 5.4 | 5.9 | 5.5 | 5.6 |
| the same, 4x | 17.5 (16.4–19.1) | 16.5 (15.6–17.2) | 17.1 (15.4–19.0) | 18.5 (17.5–20.0) |
| Key latency, p95, 1x / 4x | 11.4 / 48 | 11.5 / 49 | 11.5 / 54 | 11.4 / 52 |
| INP, 1x / 4x | 16 / 56 | 16 / 64 | 16 / 56 | 16 / 56 |
| CLS, 1x / 4x | 0.133 / 0.132 | 0.134 / 0.132 | 0.133 / 0.132 | 0.134 / 0.132 |
| DOM mutation records | 5,385 | 7,623 | 4,345 | 7,029 |
| DOM nodes added | 4,144 | 4,144 | 4,144 | 6,861 |

- **React is later to a first usable control from navigation than Solid**, on both fixtures at
  both throttles (11–32 ms between medians). It also separates behind vanilla in three of the
  four cases. From the data arriving, no pair separates, so drawing is not where the gap is;
  loading the renderer's code is the likely part, and was not measured on its own.
- **Otherwise speed does not separate**, except once: vanilla's median key latency beat Svelte's
  on `stress-catalog` at 4x, and not at 1x.
- **Solid makes the fewest DOM mutation records on `stress-catalog`**, then React, Svelte and
  vanilla. That counts how each one writes, not how fast it is.
- **Svelte inserts more nodes.** The elements are the same as React's and Solid's; the rest are
  the comment and empty text nodes that mark where its blocks are.
- At 4x, none keeps up with `stress-catalog`: its 12 s of stream took 17–18 s.

**Why `stress-catalog` shifts.** Its stock table is the second thing on the page, above 40 aisle
panels, and gets 12 rows after each aisle. The first 12 rows push the "Aisle 1" panel out of the
1280x720 view in three shifts (0.069, 0.053 and 0.010 in React, of 0.133); later rows move only
what is already off screen. Replaying the same stream with the table held in a 240 px box that
scrolls scores 0.004 in all four renderers. So the cause is the stream's layout, a growing table
above other content, and no renderer's. Some rounds read higher, up to 0.167; those were not traced.
