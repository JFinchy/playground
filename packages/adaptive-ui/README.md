# @techstore/adaptive-ui

An experiment: a page adapts its layout to how it is being read. Three states (`compact`,
`balanced`, `detailed`) and a friction flag, from hand-written rules. Framework-neutral,
no runtime dependencies.

**The weights and thresholds are hand-tuned. No accuracy has been measured**, no user has
been studied, and nothing here shows that the adapted layout is better for anyone.

The ideas come from Minko Gechev's
[cognitive adaptive UI](https://blog.mgechev.com/2026/12/23/cognitive-adaptive-ui-system1-system2).
This takes the rules-only part: no camera, no language model, nothing leaves the browser.

## Run

```bash
pnpm --filter @techstore/adaptive-ui dev   # demo on http://localhost:3700
pnpm --filter @techstore/adaptive-ui test  # unit traces, then browser tests (port 3701)
```

The browser tests need Playwright's Chromium: `pnpm --filter @techstore/adaptive-ui exec playwright install chromium`.

## Use

```ts
import { createAdaptive, mountReadout } from '@techstore/adaptive-ui'

const adaptive = createAdaptive() // stays off for a reader who has opted out
mountReadout(adaptive) // optional debug panel: which state, and why

optOutButton.onclick = () => adaptive.setEnabled(false) // remembered
optInButton.onclick = () => adaptive.setEnabled(true)   // forgets the opt-out

router.beforeRender(() => adaptive.navigate()) // the only moment the layout changes
```

Tag zones by **what they contain**, identically in every rendering, and do not nest them:

```html
<section data-aui-zone="specs">…</section>
<!-- summary | media | specs | price-breakdown | fine-print -->
<button data-aui-action="primary">Add to cart</button>
<button data-aui-repeatable>+</button>  <!-- repeated clicks here are normal -->
<div data-aui-ignore>…</div>            <!-- not counted at all -->
```

Then style the two attributes set on `<html>`:

```css
:root[data-aui-state='compact'] .extra { display: none; }
:root[data-aui-state='detailed'] .notes { display: block; }
:root[data-aui-friction='high'] .help { display: block; }
```

Make the unattributed page look like `balanced`. Collapse content rather than removing it,
so a wrong guess costs a click.

## Rules

- **Only at a navigation.** `navigate()` decides and applies. A full page load applies what
  the previous page showed, saved on `pagehide`. Nothing changes mid-read.
- **Missing is neutral.** A signal that was not observed (no mouse on touch, no scrolling
  on a short page) adds nothing. A page with no signals leaves belief as it was.
- **No feedback loop from the layout.** Reading depth is the time there was to read,
  measured against the number of words actually shown, so more text on screen does not by
  itself count as more reading. Short summaries carry little weight.
- **Hysteresis.** Belief halves at each page and adds that page's evidence (limit ±2). A
  state is entered at ±1 and left only inside ±0.4, one step at a time.
- **Friction is separate.** It never pushes towards `detailed`; while it is high, the
  state cannot be `detailed`.

### Signals

| Signal | Weight | Leans detailed | Leans compact |
| --- | ---: | --- | --- |
| `readingDepth` | 1.2 | time to read the detail zones on screen (4 words/s) | left long before that |
| `expansion` | 0.8 | opened a `<summary>` or `aria-expanded` control in a detail zone | |
| `quickAction` | 0.8 | | primary action within 8 s |
| `scrollPace` | 0.6 | under 1.2 screens/s | faster |
| `selection` | 0.6 | selected text in a detail zone | |
| `rereading` | 0.5 | went back up, then carried on | |
| `pointerPace` | 0.3 | slow mouse | fast mouse |

Friction (high at 0.5, clears below 0.25, halves each page): 4 clicks on one spot in a
second 0.6; scrolling up and down 4 times in 3 s 0.4; retyping one field 3 times 0.4.

The detail zones are `specs`, `price-breakdown` and `fine-print`.

## Privacy and opting out

- Recorded in memory for the current page: scroll position, mouse position, click position,
  zone word counts, which kind of zone had a selection, field length (never the text).
- Stored while on, in `sessionStorage`: the state, two numbers, and the last decision with its
  one-line reasons. No trace. Nothing is sent anywhere.

### Opting out

| | Observes and applies | Stores | Remembered |
| --- | --- | --- | --- |
| `setEnabled(false)`, the reader's choice | nothing | one flag, `techstore.adaptive-ui.opt-out` in `localStorage` | yes, across reloads and new sessions |
| `createAdaptive({ enabled: false })`, the host's | nothing | nothing | no |

- Opting out removes the attributes and the stored state and discards the current trace.
  The layout changes at once, since the reader asked.
- `setEnabled(true)` removes the flag. Adaptation starts again from the next navigation.
  `enabled: true` does not override the flag.
- Other open tabs on the same origin follow straight away. A host with its own toggle
  should re-read `adaptive.enabled` on the `storage` event.
- If `localStorage` is blocked or full, the opt-out lasts only until the page is left.
- The flag is per browser and origin. Clearing site data removes it.
- `optOutStorage` changes where the flag is kept.

## Accessibility

The library only sets two attributes. It never moves focus, scrolls, animates or
transitions, and neither does the demo, so there is no motion for
`prefers-reduced-motion` to reduce. If a host adds transitions, put them behind
`@media (prefers-reduced-motion: no-preference)`.

## Known limits

- Time on screen is a proxy for reading. A page left open counts for up to 30 idle seconds.
- A screen reader user may produce few events and be scored as skimming. Not tested.
- Only window scrolling is watched, not scrolling containers or shadow DOM.
- Jumps (in-page links, Home and End) look like fast scrolling.
- Not built: navigation loops and hesitation as friction signals, camera cues, any model.
