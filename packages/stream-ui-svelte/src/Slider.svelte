<script lang="ts">
  import { formatCell } from '@techstore/stream-ui'
  import { getStore, type NodeOf } from './store'

  let { node }: { node: NodeOf<'slider'> } = $props()
  const store = getStore()
  const id = $props.id()

  /** One attachment, in this order: a value set against an old range or step would be clamped. */
  function show(input: HTMLInputElement) {
    const { min, max, step } = node.props
    input.min = String(min)
    input.max = String(max)
    input.step = String(step)
    const value = String(node.value)
    if (input.value !== value) input.value = value
  }
</script>

<div class="sui-control sui-slider">
  {#if node.props.label}<label class="sui-label" for={id}>{node.props.label}</label>{/if}
  <span class="sui-output" aria-hidden="true">{formatCell(node.value)}</span>
  <input
    type="range"
    class="sui-range"
    {id}
    aria-label={node.props.label === '' ? 'Value' : undefined}
    oninput={(event) => store.setValue(node.id, Number(event.currentTarget.value))}
    {@attach show}
  />
</div>
