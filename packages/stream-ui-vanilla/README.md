# @techstore/stream-ui-vanilla

Dependency-free DOM renderer for [`@techstore/stream-ui`](../stream-ui/README.md), which holds
the contract.

```ts
import { createStreamUi } from '@techstore/stream-ui'
import { mountStreamUi } from '@techstore/stream-ui-vanilla'
import '@techstore/stream-ui/styles.css'

const ui = createStreamUi() // then ui.push(text) as the stream arrives, ui.end() when it closes

ui.onInteraction((interaction) => { /* send it on; match `interaction.action` against names you know */ })

const unmount = mountStreamUi(element, ui)
```

It keeps one element per node and patches it from each `Update`. It writes only what differs,
and never moves an element it has placed, so focus, selection and control state stay put.

`pnpm --filter @techstore/stream-ui-vanilla test` runs in headless Chromium
(`pnpm --filter e2e install:browsers` once). The behaviour both renderers share is tested in
[`apps/gen-ui-lab`](../../apps/gen-ui-lab/README.md).
