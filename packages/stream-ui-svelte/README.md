# @techstore/stream-ui-svelte

Svelte renderer for [`@techstore/stream-ui`](../stream-ui/README.md), which holds the contract.

```svelte
<script lang="ts">
  import { createStreamUi } from '@techstore/stream-ui'
  import { StreamUiView } from '@techstore/stream-ui-svelte'
  import '@techstore/stream-ui/styles.css'

  const ui = createStreamUi() // then ui.push(text) as the stream arrives, ui.end() when it closes

  ui.onInteraction((interaction) => { /* send it on; match `interaction.action` against names you know */ })
</script>

<StreamUiView {ui} />
```

Outside a Svelte app, `mountStreamUi(element, ui)` returns an unmount function.

The package ships source, so the host's build needs the Svelte plugin. Hosts whose `tsc` cannot
read `.svelte` files type-check against `types.d.ts`.

The store is read through `createSubscriber`, and each list of nodes is an `{#each}` keyed by
id. Nodes are immutable, so only components handed a new object update, and an element is
rewritten only where a value differs. Sliders and selects take the store's `value` in an
attachment, so no component keeps state of its own.

`pnpm --filter @techstore/stream-ui-svelte test` runs the shared renderer contract in headless
Chromium (`pnpm --filter e2e install:browsers` once). Behaviour is compared with the other
renderers in [`apps/gen-ui-lab`](../../apps/gen-ui-lab/README.md).
