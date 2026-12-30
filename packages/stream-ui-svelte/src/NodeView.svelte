<script lang="ts">
  import { formatCell, type Cell, type UiNode } from '@techstore/stream-ui'
  import Self from './NodeView.svelte'
  import Picture from './Picture.svelte'
  import Product from './Product.svelte'
  import Select from './Select.svelte'
  import Slider from './Slider.svelte'
  import { getStore } from './store'

  let { node }: { node: UiNode } = $props()
  const store = getStore()
  const titleId = $props.id()

  const textTags = { heading: 'h2', subheading: 'h3', caption: 'small', body: 'p' } as const

  const cellsOf = (row: readonly Cell[], width: number) => Array.from({ length: width || row.length }, (_, i) => row[i] ?? null)
</script>

{#snippet children()}
  {#each node.children as child (child.id)}<Self node={child} />{/each}
{/snippet}

<!-- A node that changes type under one id (removed and added in one chunk) changes branch. -->
{#if node.type === 'layout'}
  <div
    class="sui-layout"
    data-variant={node.props.variant}
    data-direction={node.props.direction}
    data-gap={node.props.gap}
    role={node.props.title ? 'group' : undefined}
    aria-labelledby={node.props.title ? titleId : undefined}
  >
    {#if node.props.title}<h3 class="sui-layout__title" id={titleId}>{node.props.title}</h3>{/if}
    <div class="sui-layout__body" style:--sui-columns={node.props.columns}>{@render children()}</div>
  </div>
{:else if node.type === 'text'}
  <svelte:element this={textTags[node.props.variant]} class="sui-text" data-variant={node.props.variant} data-tone={node.props.tone}>
    {node.props.text}
  </svelte:element>
{:else if node.type === 'list'}
  <!-- Keyed by position: entries are only appended or replaced, and are plain values. -->
  <svelte:element this={node.props.ordered ? 'ol' : 'ul'} class="sui-list">
    {#each node.props.items as item, i (i)}<li>{item}</li>{/each}
  </svelte:element>
{:else if node.type === 'table'}
  {@const columns = node.props.columns}
  <div class="sui-table">
    <table>
      {#if node.props.caption}<caption>{node.props.caption}</caption>{/if}
      {#if columns.length > 0}
        <thead>
          <tr>
            {#each columns as column, i (i)}<th scope="col">{column}</th>{/each}
          </tr>
        </thead>
      {/if}
      <tbody>
        {#each node.props.rows as row, r (r)}
          <tr>
            {#each cellsOf(row, columns.length) as cell, i (i)}<td>{formatCell(cell)}</td>{/each}
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
{:else if node.type === 'metric'}
  <div class="sui-metric" data-trend={node.props.trend}>
    {#if node.props.label}<p class="sui-metric__label">{node.props.label}</p>{/if}
    <p class="sui-metric__figure">
      <span class="sui-metric__value">{node.props.value === null ? '—' : formatCell(node.props.value)}</span>
      {#if node.props.unit}<span class="sui-metric__unit">{node.props.unit}</span>{/if}
    </p>
    {#if node.props.delta}<p class="sui-metric__delta">{node.props.delta}</p>{/if}
  </div>
{:else if node.type === 'button'}
  <button
    type="button"
    class="sui-button"
    data-variant={node.props.variant}
    aria-label={node.props.label === '' ? node.props.action || 'Button' : undefined}
    disabled={node.props.disabled}
    onclick={() => store.press(node.id)}
  >
    {node.props.label}
  </button>
{:else if node.type === 'slider'}
  <Slider {node} />
{:else if node.type === 'select'}
  <Select {node} />
{:else if node.type === 'image'}
  <Picture class="sui-image" src={node.props.src} alt={node.props.alt} aspect={node.props.aspect} />
{:else if node.type === 'product'}
  <Product {node} />
{:else if node.type === 'unknown'}
  <div class="sui-unknown">{@render children()}</div>
{/if}
