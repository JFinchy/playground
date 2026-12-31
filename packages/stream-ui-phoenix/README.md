# @techstore/stream-ui-phoenix

The streamed UI renderer in Phoenix LiveView: an Elixir library that ports the parser, the store
and the renderer of [`@techstore/stream-ui`](../stream-ui/README.md). That README is the contract;
this one says only how to use the package and where it differs.

The store lives in the LiveView process. A stream is pushed into it there, LiveView sends the
browser what changed, and clicks and choices come back as events.

```elixir
# mix.exs
{:stream_ui_phoenix, path: "../../packages/stream-ui-phoenix"}
```

```js
// app.js: esbuild finds this through NODE_PATH=deps
import { hooks } from 'stream_ui_phoenix'
const liveSocket = new LiveSocket('/live', Socket, { params, hooks: { ...hooks } })
```

```elixir
def mount(_, _, socket), do: {:ok, assign(socket, ui: StreamUiPhoenix.new())}

def render(assigns), do: ~H|<StreamUiPhoenix.Components.screen ui={@ui} id="advisor" />|

# Any number of times, then `StreamUiPhoenix.finish(ui, :done)`.
def handle_info({:chunk, text}, socket) do
  {ui, _update} = StreamUiPhoenix.push(socket.assigns.ui, text)
  {:noreply, assign(socket, ui: ui)}
end

def handle_event("sui:" <> _ = event, params, socket) do
  {ui, interaction} = StreamUiPhoenix.handle_event(socket.assigns.ui, event, params)
  if interaction, do: send_to_backend(interaction)
  {:noreply, assign(socket, ui: ui)}
end
```

Events also carry `screen`, the screen's `id`, for a host that shows more than one. When a
LiveComponent holds the store, give the screen `target={@myself}`.

Style it with `@techstore/stream-ui/styles.css`: the DOM is the one that README lays out.

## Commands

```bash
pnpm --filter @techstore/stream-ui-phoenix dev        # harness on http://127.0.0.1:3750
pnpm --filter @techstore/stream-ui-phoenix test       # everything below; needs Elixir
pnpm --filter @techstore/stream-ui-phoenix build      # fetch dependencies, compile
```

It needs what `apps/web-phoenix` does (Elixir 1.20 on OTP 29 is what was used, with Hex), and the
same Chromium as the other browser tests. No esbuild or Tailwind: the harness serves the client
code Phoenix and LiveView ship built.

**Without Elixir**, `build`, `typecheck` and `lint` print `SKIPPED … The Elixir code was NOT
checked.` and pass, so that the pnpm gate works on a machine with no Elixir. `REQUIRE_ELIXIR=1`
turns a skip into a failure; `test` and `dev` always fail. Turbo does not cache these three here,
so a skip is never replayed on a machine that has the tools.

## Tests

| Step | What it shows |
| --- | --- |
| `mix test` | Every recording and scenario matches `fixtures/expected`; a chunk split at every byte; node identity; browser events treated as untrusted; escaping |
| `test/parity.test.ts` | The Elixir and TypeScript stores, driven alike with the cases the Rust port uses (fixtures, hostile lines, every cap, 1,500 seeded streams of nonsense) and a few for Elixir's own traps, give equal updates, interactions, snapshots and diagnostics (messages included); 6,426 numbers format alike |
| `browser/` | In Chromium: the same DOM semantics and pixels as the vanilla renderer, the store through a socket against `fixtures/expected`, state, focus, latency, safety, mounting, diff size |

`test/parity.test.ts` imports its cases from `../stream-ui-leptos/test/cases.ts`.

## The harness

`?fixture=product-advisor|sales-dashboard|messy|stress-catalog`, `?speed=0.25|0.5|1|2|4|max`,
`?autoplay=0` (deliver nothing), `?mount=0` (no renderer), `?component=1` (also a screen held by a
LiveComponent). `window.lab` drives the store by hand:
see `Lab` in `browser/helpers.ts`. It listens on loopback only and is not compiled into a host.

## Where it differs from TypeScript

- **The store is a value.** Each call returns a new one, so there is no `subscribe` or
  `onInteraction`: `push`, `finish` and `reopen` return `{store, update}`, `set_value` returns
  `{store, update, interaction}` and `press` the interaction. `end` is `finish`, since `end` is a
  word of the language. Node ids, types and update lists are the same.
- **A lone surrogate** (`"\ud800"`) becomes U+FFFD, since an Elixir string here must be valid UTF-8
  to reach the browser. A character escaped in two halves across two `append`s does not rejoin, and
  two `select` options that differ only in lone surrogates are one. So do bytes that are not UTF-8.
- **`push` takes bytes**, so a chunk may end anywhere, even inside a code point.
- `createLineSplitter` is `StreamUiPhoenix.Lines`. `replay`, `createManualClock` and `Recording`
  are not ported: the port checklist does not ask for them, and the harness has its own timer.

## What a socket changes

- **Every change is a round trip.** A dragged slider shows the new number when the server answers.
  The thumb is never pulled back meanwhile: see `priv/static/stream_ui_phoenix.js`.
- **The screen is lost with the process.** After a disconnect LiveView mounts afresh, with an empty
  store, unless the host keeps what was streamed and pushes it again.
- **The hooks are needed.** Without them sliders and selects send nothing, and a focused element
  that LiveView moves loses focus.
- **A moved element is focused again, not left alone.** LiveView reorders by moving elements. When
  nodes are removed and added around a focused one, it is blurred and refocused in one patch, which
  a screen reader may announce and which would close an open dropdown. LiveView also blurs and
  refocuses a focused `select` whose options change.
- **The browser rewrites line ends** in attributes and text. An option value holding `\r\n` is
  matched back to the one the stream sent.
- **Server work grows with the screen.** The diff sent is small (under 500 bytes to add a node to
  the 1,400-node catalogue, whose first draw is about 1 MB), but each push still walks the tree.
  CPU time per push was not measured.

## Inside

- `json.ex` reads a wire line as `JSON.parse` does. Jason would refuse whole lines for `1e999` or a
  lone surrogate.
- `schema.ex` loads `../stream-ui/fixtures/schema.json` at compile time, so the component table and
  caps cannot drift. A new prop *kind* stops it, and needs code.
- `components.ex` keeps every part of a node in the DOM and hides the empty ones, so that a part
  arriving late does not make LiveView move its neighbours. Every node's element has an id of its
  own, and `:key`, so LiveView sends only what changed.

## In `apps/gen-ui-lab`

This renderer is a server, so it cannot be one of the lab's JavaScript modules over a TypeScript
store: the lab shows this harness in a frame. `?embed=<the lab's origin>` hides the header, posts
the status and pressed actions to the lab, and takes its Speed (without starting the replay over,
as the harness's own control does) and Replay (protocol in
[`apps/gen-ui-lab/src/embed.ts`](../../apps/gen-ui-lab/src/embed.ts)). So that another port can
frame it, the harness's Content-Security-Policy allows any `127.0.0.1` or `localhost` origin as an
ancestor. The lab's bench does not measure it; see the
[lab's README](../../apps/gen-ui-lab/README.md#leptos-and-phoenix).
