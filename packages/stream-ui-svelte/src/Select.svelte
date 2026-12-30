<script lang="ts">
  import { getStore, type NodeOf } from './store'

  let { node }: { node: NodeOf<'select'> } = $props()
  const store = getStore()
  const id = $props.id()

  /**
   * Runs for every new node, so also when only the options changed, and attachments run after
   * the DOM is written, so they are there to be chosen from.
   */
  function show(select: HTMLSelectElement) {
    const { value } = node
    if (select.value !== value) select.value = value
  }
</script>

<div class="sui-control sui-select">
  {#if node.props.label}<label class="sui-label" for={id}>{node.props.label}</label>{/if}
  <select
    class="sui-input"
    {id}
    aria-label={node.props.label === '' ? node.props.placeholder || 'Choose' : undefined}
    onchange={(event) => store.setValue(node.id, event.currentTarget.value)}
    {@attach show}
  >
    <option value="">{node.props.placeholder}</option>
    {#each node.props.options as option, i (i)}<option value={option.value}>{option.label}</option>{/each}
  </select>
</div>
