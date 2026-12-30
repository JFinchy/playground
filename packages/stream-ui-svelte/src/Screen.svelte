<script lang="ts">
  import { formatStatus, type StreamUi } from '@techstore/stream-ui'
  import { untrack } from 'svelte'
  import { createSubscriber } from 'svelte/reactivity'
  import NodeView from './NodeView.svelte'
  import { setStore } from './store'

  let { ui }: { ui: StreamUi } = $props()
  // `StreamUiView` makes a new `Screen` for each store, so reading it once here is right.
  const store = untrack(() => ui)
  setStore(store)

  const subscribe = createSubscriber((update) => store.subscribe(update))
  const snapshot = $derived.by(() => {
    subscribe()
    return store.getSnapshot()
  })
  const note = $derived(formatStatus(snapshot.status))
</script>

<div class="sui sui-root" data-status={snapshot.status}>
  {#if note}<p class="sui-status" role="status">{note}</p>{/if}{#each snapshot.root.children as child (child.id)}<NodeView
      node={child}
    />{/each}
</div>
