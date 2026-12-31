# @techstore/stream-ui-react

React renderer for [`@techstore/stream-ui`](../stream-ui/README.md), which holds the contract.

```tsx
import { createStreamUi } from '@techstore/stream-ui'
import { StreamUiView } from '@techstore/stream-ui-react'
import '@techstore/stream-ui/styles.css'

const ui = createStreamUi() // then ui.push(text) as the stream arrives, ui.end() when it closes

ui.onInteraction((interaction) => { /* send it on; match `interaction.action` against names you know */ })

<StreamUiView ui={ui} />
```

Outside a React app, `mountStreamUi(element, ui)` returns an unmount function.

The store is read with `useSyncExternalStore`; nodes are immutable and each is memoised and
keyed by id, so untouched subtrees are skipped. Sliders and selects are controlled by the
store's `value`, so no component keeps state of its own.

`pnpm --filter @techstore/stream-ui-react test` checks the server-rendered markup. Behaviour
in a browser is tested in [`apps/gen-ui-lab`](../../apps/gen-ui-lab/README.md).
