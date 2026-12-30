# @techstore/stream-ui

The framework-neutral core of the generative UI lab: a model-style stream describes an
interface, this package turns it into a tree while it is still arriving, and each framework
draws that tree. The stream is data. Nothing in it is ever executed.

```ts
import { createStreamUi, replay, type Recording } from '@techstore/stream-ui'
import recording from '@techstore/stream-ui/fixtures/product-advisor.json'

const ui = createStreamUi()
ui.subscribe(() => draw(ui.getSnapshot().root))
replay(recording satisfies Recording, ui) // or, over HTTP: for await (const text of response.body.pipeThrough(new TextDecoderStream())) ui.push(text); ui.end()
```

`pnpm --filter @techstore/stream-ui test` runs the tests, `pnpm record` rewrites `fixtures/`.

Renderers: `packages/stream-ui-react` and `packages/stream-ui-vanilla`, both shown by
`apps/gen-ui-lab`.

## Why line-delimited JSON, not markup

The stream is one JSON operation per line. A tolerant markup (`<card><text>…`) was the other
candidate. Operations won because:

- **Three implementations have to agree** (TypeScript, Rust, Elixir). Here the parser is
  "split on newlines, parse JSON", which `serde_json` and `Jason` already do. Tolerant
  markup needs a hand-written tokenizer in each language, and they would differ on unclosed
  tags, quoting and entities.
- **Errors stay on one line.** A bad line is skipped and the next one is unaffected. In
  markup a missing quote or bracket can swallow what follows.
- **Identity is stated, not guessed.** Every node has an `id`, so state stays attached to
  it. Markup would infer identity from position.
- **Revision is built in.** `set`, `append` and `remove` change earlier nodes. Markup only
  grows in document order and would need a second syntax for edits.

What it costs: the stream is more verbose than markup (token cost not measured), nothing
appears until its line ends (so long text should arrive as several `append`s), and a model
has to choose ids and name parents instead of nesting (no model has been tried on it).
[OpenAI's Intelligent UI](https://openai.com/index/how-we-built-intelligent-ui/) takes the
other route, an MDX-like format compiled to JavaScript and run in a sandbox. This lab keeps
the stream declarative.

## Wire format

UTF-8 text, one JSON object per line, `\n` or `\r\n`.

| Operation | Effect |
| --- | --- |
| `{"op":"add","id":"a","type":"text","parent":"box","props":{…}}` | New node, last child of `parent`. `parent` defaults to `"root"`; `props` is optional. |
| `{"op":"set","id":"a","props":{…}}` | Merge props. `null` restores a prop's default. |
| `{"op":"append","id":"a","prop":"text","value":"…"}` | Grow a string, or add an array of entries to an array prop. |
| `{"op":"remove","id":"a"}` | Drop the node and everything in it. |

`id` is 1–64 of `A-Z a-z 0-9 _ -`. `root` is the implicit top node and cannot be added,
changed or removed. There is no "done" operation: the transport closing ends the stream.
There is no move or insert-before, and no expressions or bindings between components.

```jsonl
{"op":"add","id":"controls","type":"layout","props":{"direction":"row"}}
{"op":"add","id":"budget","type":"slider","parent":"controls","props":{"label":"Budget","max":2000,"value":800}}
{"op":"add","id":"note","type":"text","props":{"text":"Picks under "}}
{"op":"append","id":"note","prop":"text","value":"your budget."}
```

## Components

Every prop is optional. Only `layout` (and `root`, and `unknown`) has children.
The same table, for other languages to load, is `fixtures/schema.json`.

| Type | Props, default first |
| --- | --- |
| `layout` | `direction` column·row·grid, `gap` md·none·sm·lg, `columns` 2 (integer 1–6, grid only), `variant` plain·panel, `title` "" |
| `text` | `text` "", `variant` body·heading·subheading·caption, `tone` default·muted·positive·negative |
| `list` | `items` [] (strings), `ordered` false |
| `table` | `columns` [] (strings), `rows` [] (arrays of cells), `caption` "" |
| `metric` | `label` "", `value` null (cell), `unit` "", `delta` "", `trend` flat·up·down |
| `button` | `label` "OK", `variant` primary·secondary, `action` "", `disabled` false |
| `slider` | `label` "", `min` 0, `max` 100, `step` 1 (above 0), `value` 0. **Stateful** |
| `select` | `label` "", `options` [] (`"x"` or `{"value":"x","label":"X"}`), `value` "", `placeholder` "Select…". **Stateful** |
| `image` | `src` "" (image URL), `alt` "", `aspect` video·square·wide·portrait |
| `product` | `name` "", `price` null (≥ 0), `currency` "USD" (three capitals), `image` "" (image URL), `description` "", `rating` null (0–5), `badge` "", `action` "add-to-cart", `buttonLabel` "Add to cart" |

A **cell** is a string, finite number, boolean or null. An **image URL** is `""`,
`http://…`, `https://…`, a path starting with one `/`, or a base64 PNG, JPEG, GIF or WebP
`data:` URL; anything with a space, control character or backslash, or over the string cap, is
refused.

## Bad input

`push`, `end` and `setValue` do not throw. Each problem adds `{ line, code, message }` to
`snapshot.diagnostics` (the first 100 are kept).

| Input | Result | `code` |
| --- | --- | --- |
| Not JSON: prose, code fences, a cut-off line | Line skipped | `invalid-json` |
| JSON that is not an object | Line skipped | `not-an-object` |
| Unrecognised `op` | Line skipped | `unknown-op` |
| `add` with a missing or bad `id`; any operation on `root` | Skipped | `invalid-id` |
| `set`, `append` or `remove` of an id that is not there | Skipped | `unknown-id` |
| `add` of an existing id with the same type | Props merged; position and state kept; `parent` ignored | |
| `add` of an existing id with another type | Skipped | `duplicate-id` |
| `add` with a missing, unknown or non-container `parent` | Node goes under `root` | `unknown-parent` |
| `add` with an unrecognised `type` | Node of type `unknown` with `props.sourceType` (first 64 characters); it keeps children, and later `set`/`append` on it are ignored | `unknown-type` |
| `add` with no `type` | Skipped | `unknown-type` |
| Prop the component does not have | Ignored | `unknown-prop` |
| Wrong type or out of range; `append` to a prop that cannot grow | Prop keeps its value | `invalid-prop` |
| Bad entry in `items`, `rows` or `options`; repeated option value | Entry dropped | `invalid-prop` |
| Bad cell inside a row | Cell becomes null | `invalid-prop` |
| `push` after `end()` (`setValue` still works) | Ignored | `closed` |

Caps (`LIMITS`, code `limit`): 1,000,000 characters a line (line discarded), 20,000 nodes
(further `add`s skipped), 32 levels (node goes under `root`), 100,000 characters a string
and 10,000 entries an array (both truncated). Characters are Unicode code points.

## Renderer contract

A renderer needs nothing beyond this section and the component table.

### The store

| Call | Meaning |
| --- | --- |
| `push(chunk)` | Feed text split anywhere. Only complete lines are applied. Returns an `Update`. |
| `end()` | Apply an unterminated last line and set `status` to `done`. |
| `setValue(id, value)` | Record a user's choice: a finite number for a slider, an option value (or `""`) for a select. Anything else is ignored. |
| `getSnapshot()` | `{ revision, status, root, diagnostics }`. The same object until something changes, so it works as React's `useSyncExternalStore` snapshot. |
| `getNode(id)` | The current node, or `undefined`. |
| `subscribe(fn)` | `fn(update)` after each change. Returns the unsubscribe function. |

### Nodes

```ts
{ id, type, props, children }          // every prop present, defaults filled in
{ id, type: 'slider', …, value: number }
{ id, type: 'select', …, value: string }
```

Nodes are immutable. A node that did not change, and has no changed descendant, is **the
same object** as before; a changed node and all its ancestors are new objects. So
`React.memo` on a component that receives `node` skips untouched subtrees.

**Key by `node.id`, never by object or position**: React `key={node.id}`, Svelte
`{#each node.children as child (child.id)}`, Solid `reconcile(root, { key: 'id' })` in a
store (a plain `<For>` over the nodes would remount every changed one).

### Updating a retained DOM

`Update` is `{ revision, added, updated, removed }`, lists of ids. Apply them in this order:

1. For each id in `removed` (descendants are listed too): detach its element and forget it.
2. For each id in `added` (parents come before children): create an empty element.
3. For each id in `added` and then `updated`: write the node's props and value onto its
   element. If it has children, append the element of every child that is not in it yet.

Appending is enough to keep order, because children are only ever added at the end. An id
may be in both `removed` and `added` (replaced within one chunk); the order above handles
it. `updated` means props, value or child list changed, and may now and then include a
node that ends up looking the same.

Two cases the steps above do not cover:

- **Mounting late.** The store may already hold content. Draw `getSnapshot().root` and
  everything under it first, then subscribe.
- **A stale id.** If an earlier subscriber pushes while being told, an `Update` can name a
  node in `added` or `updated` that `getNode` no longer returns. Skip it; the update that
  removed it follows.

### State

The stream's `value` is a slider's or select's starting point. It follows the stream until
the user calls `setValue`; after that **the user's choice wins** over later `set`s.

- `node.value` is what to draw. Do not draw `node.props.value`.
- A slider value is clamped into `[min, max]` (`max` below `min` counts as `min`). A wider
  range later brings the user's original number back. It is not snapped to `step`.
- A select shows `""` (the placeholder) while the chosen option is not offered, and returns
  to the choice if it reappears.
- Removing a node discards its state.

Keep no copy of this state in components: read `node.value`, write with `setValue`.

### Drawing each node

Defaults should look finished with no props set. Gap sizes: none 0, sm 8px, md 16px, lg 24px.

| Type | Draw |
| --- | --- |
| `root` | Its children in a column, gap md. |
| `layout` | Flex column, wrapping flex row, or grid of `columns` equal tracks. `panel` adds a border and padding. A non-empty `title` is a heading above the children. |
| `text` | heading → `h2`, subheading → `h3`, caption → small, body → `p`. |
| `list` | `ol` if `ordered`, else `ul`. |
| `table` | `columns` as the header, `caption` if set. Each row shows as many cells as there are columns (missing ones empty, extra ones ignored); with no columns, show all the row's cells. |
| `metric` | `label`, a large `value` followed by `unit`, then `delta` coloured by `trend` (up positive, down negative). Null value is "—". The colour follows the direction only, so phrase `delta` to say whether it is good. |
| `button` | `<button type="button">`; on click, hand `{ id, action }` to the host. |
| `slider` | Labelled `input type="range"` showing `value`. Set `min`, `max` and `step` **before** `value`, or the browser clamps it against the old range. On input, `setValue(id, Number(input.value))`. |
| `select` | Labelled `select` whose first option is `placeholder` with value `""`. Build options **before** setting `value`. On change, `setValue(id, select.value)`. |
| `image` | Reserve the `aspect` box (video 16/9, square 1, wide 21/9, portrait 3/4) to avoid layout shift. Empty `src` is an empty box. Always set `alt`; use `referrerpolicy="no-referrer"`. |
| `product` | A card: image in a 4/3 box, `badge`, `name`, `★ rating`, `description`, price and a button labelled `buttonLabel` that hands `{ id, action }` to the host. Hide what is empty or null. |
| `unknown` | Just its children. |

Formatting, so frameworks match: a number with no fraction has no decimal point (`3`, not
`3.0`); booleans are "Yes"/"No"; a null cell is empty. A price is `$12.50` for USD and
`EUR 12.50` otherwise, always two decimals.

The table leaves some things open. These are settled here so that renderers agree:

| Case | Draw |
| --- | --- |
| A layout with a `title` | The title is an `h3`, and the box is a `group` named by it. |
| A product `name` | An `h4`. The card is an `article` named by it, and its button is described by it. |
| A slider with an empty `label` | No visible label; the control is named "Value". |
| A select with an empty `label` | No visible label; the control is named by `placeholder`, else "Choose". |
| A button with an empty `label` | Named by `action`, else "Button". |
| A product with an empty `buttonLabel` | No button. |
| A rating | Shown as `★ 4.6`, read as "Rated 4.6 out of 5". |

`formatCell` and `formatPrice` implement the formats above for TypeScript renderers. A
value off the `step` grid is printed as it is, while a range input moves its thumb to the
nearest step.

### Shared DOM and styling

`@techstore/stream-ui/styles.css` styles the DOM renderers, in light and dark, so they look
alike. It is optional, and it relies on these class names and data attributes. A part with
nothing to show is absent or `hidden`; `label` and `input` are tied by `for` and `id`, with
ids unique to each mount.

| Node | DOM |
| --- | --- |
| `root` | `div.sui.sui-root` |
| `layout` | `div.sui-layout[data-variant][data-direction][data-gap]` > `h3.sui-layout__title` + `div.sui-layout__body` (`--sui-columns`), which holds the children |
| `text` | `h2`, `h3`, `small` or `p` `.sui-text[data-variant][data-tone]` |
| `list` | `ul` or `ol` `.sui-list` > `li` |
| `table` | `div.sui-table` > `table` > `caption`, `thead th[scope=col]`, `tbody` |
| `metric` | `div.sui-metric[data-trend]` > `p.sui-metric__label`, `p.sui-metric__figure` (`span.sui-metric__value`, a space, `span.sui-metric__unit`), `p.sui-metric__delta` |
| `button` | `button.sui-button[data-variant]` |
| `slider` | `div.sui-control.sui-slider` > `label.sui-label`, `span.sui-output[aria-hidden]`, `input.sui-range` |
| `select` | `div.sui-control.sui-select` > `label.sui-label`, `select.sui-input` |
| `image` | `div.sui-media.sui-image[data-aspect]` > `img` |
| `product` | `article.sui-product` > `div.sui-media.sui-product__media` > `img[alt=""]`, then `span.sui-product__badge`, `h4.sui-product__name`, `span.sui-product__rating[role=img]`, `p.sui-product__description`, `div.sui-product__footer` (`span.sui-product__price`, `button.sui-button`) |
| `unknown` | `div.sui-unknown` (`display: contents`) |

Below 560px the stylesheet stacks grid columns into one, so that narrow screens reflow.

**Safety.** Every string is text: use `textContent` or the framework's escaping, never
`innerHTML`. Do not evaluate `action`; match it against names the host knows. Image URLs
are checked for scheme only, so a host that renders real model output should also restrict
where images load from: a URL can carry data to whoever serves it.

## Recordings and replay

```json
{ "name": "…", "description": "…", "chunks": [{ "at": 35, "data": "{\"op\":\"ad" }] }
```

`at` is milliseconds from the start. Chunks cut lines anywhere, but not inside a code point.

```ts
const playback = replay(recording, ui, { speed: 2 }) // speed: Infinity removes the gaps
playback.cancel()
await playback.done // 'completed' | 'cancelled'

const clock = createManualClock() // time moves only when told
replay(recording, ui, { clock })
clock.advance(100)
clock.runAll()
```

| Fixture | What it exercises |
| --- | --- |
| `product-advisor` | Controls, cards filled in after they appear, a slider the stream revises |
| `sales-dashboard` | Metrics set late, a table that grows row by row |
| `messy` | Prose, fences, bad lines, unknown components, a cut-off ending |
| `stress-catalog` | About 1,400 nodes, 1,200 product cards and a 480-row table |

The content is written by hand in `scripts/record.ts` (the catalogue by loops). Chunk
boundaries and timing come from a seeded generator, not from a captured model stream.

## Porting to Rust or Elixir

Implement the wire format, the tables above and `value`. Check a port by feeding it each
fixture and comparing with `fixtures/expected/`: `status`, `root` and `diagnostics` as
`[line, code]` pairs (`stress-catalog` has no expected file). These files were generated by
this implementation, so they pin its behaviour; they are not an independent check of it.

- Lines are 1-based and count blank ones. A blank line is only spaces, tabs and `\r`. A
  byte order mark before the first line is ignored.
- `add` checks, in order: id, type, existing id, node cap, parent, known type, props.
- Compare diagnostics sorted by line then code: JSON map order differs between languages.
- `serde_json` and `Jason` may reject a whole line holding `1e999` or a lone surrogate,
  where JavaScript rejects only the value or accepts it. No fixture depends on this.
- Keyed lists that reuse an item's view for an unchanged key (Leptos `<For>`) need the
  node's data in a signal, or changes to an existing id will not show.
