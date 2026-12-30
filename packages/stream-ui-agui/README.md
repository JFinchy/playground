# @techstore/stream-ui-agui

[`@techstore/stream-ui`](../stream-ui) screens carried over
[AG-UI 1.0](https://docs.ag-ui.com/spec/1.0/index.md), both ways, plus the user's interactions
going back. Built against `@ag-ui/core`, `@ag-ui/client` and `@ag-ui/encoder` 1.0.9. The server
replays the recorded fixtures; no model is called.

```sh
pnpm --filter @techstore/stream-ui-agui serve    # 127.0.0.1:3800; PORT=, SPEED= to change
pnpm --filter @techstore/stream-ui-agui client sales-dashboard   # reassemble, compare with direct parsing
pnpm --filter @techstore/stream-ui-agui test     # uses ports 3800-3899
```

```ts
import { createClient } from '@techstore/stream-ui-agui'

const client = createClient({
  url: 'http://127.0.0.1:3800/fixtures/product-advisor',
  onSurface: (surfaceId, ui) => ui.subscribe(() => draw(surfaceId, ui.getSnapshot().root)),
})
const { outcome, surfaceIds } = await client.run().done
await client.interact(surfaceIds[0]!, 'budget', 1200).done
```

The adapter alone (no HTTP) is `createEncoder` (wire text to events) and `createReceiver`
(events to stores; `toWire` gives the text back).

## How it maps

One stream-ui stream is one **activity message**: rendering material that keeps its place in the
conversation and is never sent back to the agent. AG-UI's own
[A2UI middleware](https://www.npmjs.com/package/@ag-ui/a2ui-middleware) carries UI the same way.

| stream-ui | AG-UI |
| --- | --- |
| A new screen | `ACTIVITY_SNAPSHOT`, `activityType: "techstore.stream-ui"`, `content: { ops: [] }` |
| The operations completed by one chunk | `ACTIVITY_DELTA` with a JSON Patch `add /ops/-` for each |
| Transport closes, all is well | `RUN_FINISHED` (success): the receiver calls `ui.end()` |
| (no equivalent) | `RUN_FINISHED` (cancelled), `RUN_ERROR`, truncation: `end()` is **not** called |
| `button` click, slider or select change | A new run, with `forwardedProps["techstore.stream-ui"].interaction` |

An entry in `ops` is normally the operation object. It is the raw line, as a string, when the line
is not a JSON object or would change if rewritten (`1e999`, `-0`, a `__proto__` key, very deep
nesting), and `null` when it was over the line cap. So line numbers and diagnostics come out as they
do from direct parsing.

Why not the alternatives: `STATE_*` is shared state that round-trips to the agent on every run;
`CUSTOM` may legally be ignored and leaves no trace in history; `STATE_DELTA`-style patches of the
built tree have no way to express "append to a string" short of resending it.

**Interactions** are `{type: "change", surfaceId, nodeId, value}` or
`{type: "action", surfaceId, nodeId, action, values}`, where `values` holds every control on the
screen. `RunAgentInput` is the only message AG-UI sends upstream. Interrupt and resume was not used:
it ends a run that cannot proceed without an answer, and every interrupt must then be answered,
whereas these screens do not block and can be used again and again. The replay server answers with a
new screen that says what it received. A model-backed agent would have to put the interaction into
the model's context itself: the protocol gives `forwardedProps` no meaning.

**Outcomes** of `client.run().done`: `success`, `cancelled`, `interrupt`, `aborted` (we hung up),
`truncated` (the stream stopped with no terminal event) and `error`.

## The server

`POST /fixtures/{name}?speed=N` with a `RunAgentInput` (`Content-Type: application/json`) answers
`text/event-stream`. `createAgUiServer` (from `@techstore/stream-ui-agui/server`) also has
`cancel(runId)`, which ends a run with the cancelled outcome. It binds to 127.0.0.1, has no
authentication and sends **no CORS headers**, so a browser app needs a dev-server proxy. SSE only;
the protobuf binding is not offered.

## Limits

- `@ag-ui/client` by default applies every patch to its own copy of the message and clones it each
  time, which is quadratic: replaying `stress-catalog` took about 9 s that way and 1.5 s without
  (one machine, one measurement). `createClient` turns it off. Another AG-UI client that
  materialises the activity will pay that cost.
- Nothing is resumed. AG-UI's SSE binding has no resumption; a broken run is run again.
- Tested with `@ag-ui/client` in Node only. Not tried in a browser or with another AG-UI
  implementation.

## What the stream-ui format lacks for this

- **No failed, cancelled or truncated state.** `status` is `streaming` or `done`, so a screen that
  will never finish looks the same as one still arriving. The host has to keep the run outcome.
- **A finished stream cannot be continued.** After `end()`, `push` is ignored, so a server cannot
  revise a screen in answer to an interaction; it has to send another one.
- **No screen identity or format version** in the stream. The activity `messageId` stands in for
  the first; the second is missing.
- **No outgoing event contract.** `button` hands `{id, action}` to "the host" by convention, and an
  `Update` does not say whether the user or the stream caused it, so the host must hook every control.
- **The framing rules are not exported** (line splitting, code-point cap, BOM). `src/encode.ts`
  repeats them and would drift if they changed.

## A2UI as an alternative description format

Compared with [A2UI v1.0](https://a2ui.org/specification/v1.0-a2ui/) and its
[basic catalog](https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json). Nothing of A2UI
is implemented here. A2UI has its own AG-UI binding, so choosing it would replace this package's
format, not its transport.

**Maps closely**

| stream-ui | A2UI |
| --- | --- |
| One stream | A surface (`createSurface`, `surfaceId`); `deleteSurface` has no counterpart here |
| `add` / `set` | `updateComponents`: a flat list with ids, restating each changed component |
| `layout` column, row | `Column`, `Row` |
| `layout` `variant: panel` | `Card` around one `Column` or `Row` |
| `text` body, caption | `Text` with the same variants |
| `image` `src`, `alt` | `Image` `url`, `description` |
| `slider` | `Slider` (`max` and `value` required) |
| `select` | `ChoicePicker` `mutuallyExclusive` (its value is a list) |
| `button` `action` | `Button` with `action.event.name`; the label is a child `Text` |
| Interaction going back | `action`: `name`, `surfaceId`, `sourceComponentId`, `timestamp`, `context` |

**Maps only by changing shape**

- **Tree building.** Here a child names its `parent`; in A2UI a parent lists its `children`, so each
  `add` also rewrites the parent. A2UI needs a component with id `root`; here it is implicit.
- **Ids.** A2UI ids follow Unicode identifier rules, so `user-card` and `1st` are invalid there and
  valid here: ids would need rewriting.
- **Streaming text and rows.** A2UI has no `append`. Text grows by sending the whole value again
  (`updateDataModel` or the component); table-like data grows by writing data-model paths.
- **Removal.** There is no component removal message: the parent stops listing the child.
- **Headings** and a `layout`'s `title` become `Text` with Markdown, not a variant or a prop.
- **`list`** items are strings here; an A2UI `List` holds components, one `Text` each.
- **`step`** is an increment here; `steps` there counts divisions.
- **Prices** would be formatted with the `formatCurrency` function rather than by the renderer.
- **State ownership.** Here the user's choice outlives later `set`s. In A2UI inputs write to the data
  model and a later `updateDataModel` of that path replaces what the user chose.

**Does not map**

- Into the **basic** catalog: `table`, `metric`, `product`, `layout` `grid`, `columns` and `gap`,
  `text` `tone`, `button` `disabled`, `list` `ordered`, `image` `aspect`, `select` `placeholder`.
  A custom catalog could define most of these one to one, at the cost of renderers that only know
  the basic catalog.
- **From A2UI, absent here:** data binding and templated lists, client-side functions and
  validation checks, `TextField`, `CheckBox`, `DateTimeInput`, `Tabs`, `Modal`, `Video`,
  `AudioPlayer`, `Icon`, `Divider`, multiple and deletable surfaces, function calls in both
  directions, and an `error` message back to the agent.
- **Tolerance.** stream-ui defines what every bad line does (skip it, say why, go on). A2UI
  validates against schemas and reports errors to the agent; model prose mixed into the stream is
  not something its wire format describes.

The trade is that A2UI is a shared standard with renderers for several platforms and is far more
expressive. stream-ui is smaller, streams text and rows more cheaply, and is small enough to
reimplement in another language from its own README.
