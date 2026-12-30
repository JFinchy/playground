<script lang="ts">
  import { formatCell, formatPrice } from '@techstore/stream-ui'
  import Picture from './Picture.svelte'
  import { getStore, type NodeOf } from './store'

  let { node }: { node: NodeOf<'product'> } = $props()
  const store = getStore()
  const nameId = $props.id()
  const describedBy = $derived(node.props.name ? nameId : undefined)
</script>

<article class="sui-product" aria-labelledby={describedBy}>
  {#if node.props.image}<Picture class="sui-product__media" src={node.props.image} alt="" />{/if}
  {#if node.props.badge}<span class="sui-product__badge">{node.props.badge}</span>{/if}
  {#if node.props.name}<h4 class="sui-product__name" id={nameId}>{node.props.name}</h4>{/if}
  {#if node.props.rating !== null}
    <span class="sui-product__rating" role="img" aria-label="Rated {formatCell(node.props.rating)} out of 5">
      ★ {formatCell(node.props.rating)}
    </span>
  {/if}
  {#if node.props.description}<p class="sui-product__description">{node.props.description}</p>{/if}
  <div class="sui-product__footer">
    {#if node.props.price !== null}<span class="sui-product__price">{formatPrice(node.props.price, node.props.currency)}</span>{/if}
    {#if node.props.buttonLabel}
      <button type="button" class="sui-button" data-variant="primary" aria-describedby={describedBy} onclick={() => store.press(node.id)}>
        {node.props.buttonLabel}
      </button>
    {/if}
  </div>
</article>
