# @techstore/stream-ui-solid

Solid renderer for [`@techstore/stream-ui`](../stream-ui/README.md), which holds the contract.

```tsx
import { createStreamUi } from '@techstore/stream-ui'
import { StreamUiView } from '@techstore/stream-ui-solid'
import '@techstore/stream-ui/styles.css'

const ui = createStreamUi() // then ui.push(text) as the stream arrives, ui.end() when it closes

ui.onInteraction((interaction) => { /* send it on; match `interaction.action` against names you know */ })

<StreamUiView ui={ui} />
```

Outside a Solid app, `mountStreamUi(element, ui)` returns an unmount function. Unmounting clears
the element, so give it an empty one.

The package ships source, so the host's build needs `vite-plugin-solid` (or Solid's Babel
preset) to reach it. In an app that also has JSX of another kind, limit the plugin to Solid's
files and restore the other JSX settings, as
[`apps/gen-ui-lab/vite.config.ts`](../../apps/gen-ui-lab/vite.config.ts) does. Hosts type-check
against `types.d.ts`, so that their `tsc` never reads Solid's JSX with other settings.

The store is read with `from`. Each list of nodes is a `<Key by="id">`, which holds each node in
a signal that fires only for a new object; nodes are immutable, so a component runs once and
only the bindings whose value differs write to the DOM. It is not a Solid store: `reconcile`
would write into the stream store's own nodes. Sliders and selects take the store's `value`, so
no component keeps state of its own.

`pnpm --filter @techstore/stream-ui-solid test` runs the shared renderer contract in headless
Chromium (`pnpm --filter e2e install:browsers` once). Behaviour is compared with the other
renderers in [`apps/gen-ui-lab`](../../apps/gen-ui-lab/README.md).
