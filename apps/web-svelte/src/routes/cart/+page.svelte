<script lang="ts">
  import { cartStore, cartTotal, cartCount } from '$lib/stores/cart';

  function handleRemoveFromCart(productId: string) {
    cartStore.removeFromCart(productId);
  }

  function handleClearCart() {
    cartStore.clearCart();
  }
</script>

<div class="border border-gray-200 rounded-lg p-4 bg-white shadow-sm h-fit sticky top-4 min-w-[300px]">
  <h2 class="text-xl font-bold mb-4 flex justify-between items-center">
    <span>Shopping Cart</span>
    <span class="text-sm bg-blue-100 text-blue-800 px-2 py-1 rounded-full">{$cartCount}</span>
  </h2>
  
  <div class="flex flex-col gap-4 max-h-[60vh] overflow-y-auto mb-4">
    {#if $cartStore.items.length === 0}
      <div class="text-gray-500 text-center py-8">Your cart is empty. <br/>Start shopping!</div>
    {:else}
      {#each $cartStore.items as item (item.id)}
        <div class="flex gap-3 border-b border-gray-100 pb-3 last:border-0 last:pb-0">
          <div class="w-16 h-16 bg-gray-100 rounded overflow-hidden shrink-0">
               <img src={item.product?.image} class="w-full h-full object-cover" alt={item.product?.name} />
          </div>
          <div class="flex-1 min-w-0">
              <div class="font-medium line-clamp-1 text-sm">{item.product?.name}</div>
              <div class="text-xs text-gray-500 mt-1">Qty: {item.quantity} x ${item.product?.price}</div>
              <button class="text-xs text-red-500 hover:text-red-700 underline mt-1 cursor-pointer" on:click={() => handleRemoveFromCart(item.productId)}>Remove</button>
          </div>
          <div class="font-bold text-sm">
              ${((item.product?.price || 0) * item.quantity).toFixed(2)}
          </div>
        </div>
      {/each}
    {/if}
  </div>

  {#if $cartStore.items.length > 0}
    <div class="border-t border-gray-200 pt-4 mt-auto">
        <div class="flex justify-between items-center text-lg font-bold mb-4">
            <span>Total:</span>
            <span>${$cartTotal.toFixed(2)}</span>
        </div>
        <button class="w-full bg-green-600 text-white py-2 rounded font-bold hover:bg-green-700 active:scale-95 transition-transform mb-2 cursor-pointer">
            Checkout
        </button>
        <button on:click={handleClearCart} class="w-full text-gray-500 text-sm hover:text-gray-700 underline cursor-pointer">
            Clear Cart
        </button>
    </div>
  {/if}
</div>
