<script lang="ts">
  import { 
    cartStore, 
    cartTotal, 
    cartDiscount, 
    cartPromoCode, 
    cartPromoStatus,
    secondsRemaining 
  } from '../stores/cart';
  import { fade } from 'svelte/transition';

  let promoInput = '';

  function handleApply() {
    cartStore.applyPromo(promoInput);
  }

  function handleRemovePromo() {
    cartStore.resetPromo();
    promoInput = '';
  }

  // Formatting helper
  function formatTime(seconds: number | null) {
    if (seconds === null) return '';
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }
</script>

<div class="bg-white rounded-xl shadow-sm border border-gray-200 p-6 sticky top-6">
  <div class="flex justify-between items-center mb-6">
    <h2 class="text-xl font-bold text-gray-900">Your Cart</h2>
    <button 
      class="text-sm text-red-600 hover:text-red-800"
      on:click={() => cartStore.clearCart()}
    >
      Clear
    </button>
  </div>

  {#if $secondsRemaining !== null}
    <div class="bg-orange-100 text-orange-800 p-2 text-center font-bold text-sm mb-4 rounded" transition:fade>
      Time Remaining: {formatTime($secondsRemaining)}
    </div>
  {/if}

  <div class="space-y-4 mb-6">
    {#if $cartStore.items.length === 0}
      <p class="text-gray-500 text-center py-8">Your cart is empty</p>
    {:else}
      {#each $cartStore.items as item (item.id)}
        <div class="flex justify-between items-center pb-4 border-b border-gray-100 last:border-0" transition:fade>
          <div>
            <h3 class="font-medium text-gray-900">{item.product?.name}</h3>
            <p class="text-sm text-gray-500">
              ${item.product?.price} x {item.quantity}
            </p>
          </div>
          <div class="flex items-center gap-4">
            <span class="font-bold text-gray-900">
              ${((item.product?.price || 0) * item.quantity).toFixed(2)}
            </span>
            <button 
              on:click={() => cartStore.removeFromCart(item.productId)}
              class="text-gray-400 hover:text-red-500"
            >
              ×
            </button>
          </div>
        </div>
      {/each}
    {/if}
  </div>

  {#if $cartStore.items.length > 0}
    <div class="mb-6 p-3 bg-gray-50 rounded border border-gray-100">
      {#if $cartPromoCode}
        <div class="flex justify-between items-center">
           <span class="text-green-600 font-medium text-sm">Code {$cartPromoCode} applied!</span>
           <button on:click={handleRemovePromo} class="text-red-500 text-xs underline">Remove</button>
        </div>
      {:else}
        <div class="flex gap-2">
           <input 
             type="text"
             placeholder="Promo Code"
             class="flex-1 border border-gray-300 rounded px-2 py-1 text-sm"
             bind:value={promoInput}
           />
           <button 
             on:click={handleApply}
             disabled={$cartPromoStatus === 'validating'}
             class="bg-gray-800 text-white px-3 py-1 rounded text-sm disabled:opacity-50"
           >
             {$cartPromoStatus === 'validating' ? '...' : 'Apply'}
           </button>
        </div>
      {/if}
      {#if $cartPromoStatus === 'invalid'}
         <p class="text-red-500 text-xs mt-1">Invalid code</p>
      {/if}
    </div>
  {/if}

  <div class="space-y-2 border-t border-gray-200 pt-4">
    <div class="flex justify-between text-gray-600">
      <span>Subtotal</span>
      <span>${$cartTotal.toFixed(2)}</span>
    </div>
    {#if $cartDiscount > 0}
      <div class="flex justify-between text-green-600">
        <span>Discount</span>
        <span>-${$cartDiscount.toFixed(2)}</span>
      </div>
    {/if}
    <div class="flex justify-between text-xl font-bold text-gray-900 pt-2">
      <span>Total</span>
      <span>${($cartTotal - $cartDiscount).toFixed(2)}</span>
    </div>
    <button class="w-full bg-blue-600 text-white py-3 rounded-lg font-bold hover:bg-blue-700 transition-colors mt-4">
      Checkout
    </button>
  </div>
</div>
