<!--
  @component
  Svelte renderer for `@techstore/stream-ui`. The store's nodes are immutable and each list is
  keyed by node id, so only components handed a new object update, and an element is rewritten
  only where a value differs. Control state lives in the stream store. Style it with
  `@techstore/stream-ui/styles.css`.
-->
<script lang="ts">
  import type { StreamUi } from '@techstore/stream-ui'
  import Screen from './Screen.svelte'

  let { ui }: { ui: StreamUi } = $props()
</script>

<!-- Another store is another screen, drawn from nothing. -->
{#key ui}<Screen {ui} />{/key}
