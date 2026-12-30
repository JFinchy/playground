# @techstore/stream-ui-leptos

The streamed UI renderer in Leptos: a Rust crate (WebAssembly) that ports the parser, the store
and the renderer of [`@techstore/stream-ui`](../stream-ui/README.md). That README is the
contract; this one says only how to use the crate and where it differs.

```rust
use stream_ui_leptos::{mount_stream_ui, EndStatus, StreamUi, StreamUiView};

let ui = StreamUi::new();
let listening = ui.on_interaction(|interaction| send(interaction)); // `.cancel()` to stop
view! { <StreamUiView ui=ui.clone()/> }                             // or: mount_stream_ui(element, ui.clone())
ui.push(chunk);                                                     // any number of times
ui.end(EndStatus::Done);
```

Style it with `@techstore/stream-ui/styles.css`: the DOM is the one that README lays out.

## Commands

```bash
pnpm --filter @techstore/stream-ui-leptos dev        # harness on http://localhost:3660
pnpm --filter @techstore/stream-ui-leptos test       # everything below; needs Rust
pnpm --filter @techstore/stream-ui-leptos build      # release harness into dist/
```

It needs stable Rust, the `wasm32-unknown-unknown` target and trunk 0.20.3, as `apps/web-leptos`
does, and the same Chromium as the other browser tests.

**Without them**, `build`, `typecheck` and `lint` print `SKIPPED … The Rust code was NOT
checked.` and pass, so that the pnpm gate works on a machine with no Rust. `REQUIRE_RUST=1`
turns a skip into a failure; `test` and `dev` always fail. Turbo does not cache these three here,
so a skip is never replayed on a machine that has the tools.

## Tests

| Step | What it shows |
| --- | --- |
| `cargo test` | Every recording and scenario matches `fixtures/expected`; node identity and subscriber order |
| `test/parity.test.ts` | The Rust and TypeScript stores, driven alike with the fixtures, the hostile lines, every cap and 1,500 seeded streams of nonsense, give equal updates, interactions, snapshots and diagnostics (messages included); 6,426 numbers format alike |
| `browser/` | In Chromium, on a debug and then a release build: the same DOM semantics and pixels as the vanilla renderer, the WebAssembly store against `fixtures/expected`, state, focus, safety, mounting |

## The harness

`?fixture=product-advisor|sales-dashboard|messy|stress-catalog`, `?speed=0.25|0.5|1|2|4|max`,
`?autoplay=0` (deliver nothing), `?mount=0` (no renderer). `window.lab` drives the store by hand:
see `Lab` in `browser/helpers.ts`.

## Where it differs from TypeScript

- **A lone surrogate** (`"\ud800"`) becomes U+FFFD, since a Rust string cannot hold one. So a
  character escaped in two halves across two `append`s does not rejoin, and two `select` options
  that differ only in lone surrogates are one. The TypeScript store keeps both.
- **`push` takes `&str`**, so a chunk cannot end inside a code point. Decode bytes with a
  streaming decoder first, as `TextDecoderStream` does.
- **A listener must not panic.** WebAssembly cannot catch it, where TypeScript logs a throwing
  subscriber and carries on.
- **`Subscription::cancel`** takes the place of the returned unsubscribe function; dropping the
  handle keeps listening.
- `createLineSplitter` is `LineSplitter`. `replay`, `createManualClock` and `Recording` are not
  ported: the port checklist does not ask for them, and the harness has its own timer.

## Inside

- `src/json.rs` reads a wire line as `JSON.parse` does. `serde_json` would refuse whole lines for
  `1e999`, lone surrogates or deep nesting.
- `src/schema.rs` loads `../stream-ui/fixtures/schema.json` at compile time, so the component
  table and caps cannot drift. A new prop *kind* stops it, and needs code.
- `src/view.rs` gives each node one signal and one view. Removals are applied before additions,
  because Leptos 0.6's `<For>` moves kept elements when one change does both, and a moved
  element loses focus.

Leptos is 0.6, to match `apps/web-leptos`; moving both to a later release is in the roadmap.

It is slower than the vanilla renderer: pushing `stress-catalog`'s 1,177 chunks back to back
took about 340 ms against 100 ms (two runs of each, release build, headless Chromium, on a busy
M1 Pro). That is one indication, not a benchmark.

## In `apps/gen-ui-lab`

The lab shows this harness in a frame: its renderers are JavaScript modules over the TypeScript
store, and this one draws the Rust store. `?embed=<the lab's origin>` hides the header, posts the
status and pressed actions to the lab, and takes its Speed and Replay
(protocol in [`apps/gen-ui-lab/src/embed.ts`](../../apps/gen-ui-lab/src/embed.ts)). The lab's
bench does not measure it; see the [lab's README](../../apps/gen-ui-lab/README.md#leptos-and-phoenix).

For that host, `scripts/rust.mjs` also has `available` (exit 1 if the toolchain is missing) and
`serve` (build into `target/harness` and serve it, with no watcher), and `dev` and `serve` take
`PORT`.

To measure it beside the others it would have to be a module over the lab's page instead: export
the crate's store from WebAssembly with the `StreamUi` interface and let the lab make the store
through the renderer. Not done.
