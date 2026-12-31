<script lang="ts">
  import {
    cartStore,
    cartTotal,
    cartDiscount,
    cartPromoCode,
    cartPromoStatus,
    secondsRemaining
  } from '../stores/cart';
  import { cartOpen } from '../stores/ui';

  let promoInput = '';

  /** While the cart is open: focus is inside it, the page behind is inert, Escape closes it. */
  function holdFocus(drawer: HTMLElement, open: boolean) {
    let release = () => {};
    const update = (open: boolean) => {
      release();
      release = () => {};
      if (!open) {
        drawer.inert = true;
        return;
      }
      const opener = document.activeElement as HTMLElement | null;
      const behind = drawer.parentElement!.querySelectorAll<HTMLElement>(':scope > header, :scope > main');
      behind.forEach((el) => (el.inert = true));
      drawer.inert = false;
      // The first button is Close. The drawer is still sliding in: do not scroll to it.
      drawer.querySelector('button')!.focus({ preventScroll: true });
      const onKey = (e: KeyboardEvent) => e.key === 'Escape' && cartOpen.set(false);
      document.addEventListener('keydown', onKey);
      release = () => {
        document.removeEventListener('keydown', onKey);
        behind.forEach((el) => (el.inert = false));
        opener?.focus({ preventScroll: true });
      };
    };
    update(open);
    return { update, destroy: () => release() };
  }

  function handleApply() {
    cartStore.applyPromo(promoInput);
  }

  function handleRemovePromo() {
    cartStore.resetPromo();
    promoInput = '';
  }

  function formatTime(seconds: number | null) {
    if (seconds === null) return '';
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  }
</script>

<!-- Same drawer as web-react (storefront parity is checked by `pnpm parity`). -->
<div
  use:holdFocus={$cartOpen}
  role="dialog"
  aria-modal="true"
  aria-labelledby="cart-title"
  class="fixed inset-y-0 right-0 w-96 bg-white shadow-xl transform transition-transform duration-300 ease-in-out z-50 flex flex-col {$cartOpen ? 'translate-x-0' : 'translate-x-full'}"
>
  <div class="p-4 border-b flex justify-between items-center bg-gray-50">
    <h2 id="cart-title" class="text-xl font-bold">Shopping Cart</h2>
    <button on:click={() => cartOpen.set(false)} class="text-gray-500 hover:text-black">Close</button>
  </div>

  {#if $secondsRemaining !== null}
    <div class="bg-orange-100 text-orange-800 p-2 text-center font-bold text-sm">
      Time Remaining: {formatTime($secondsRemaining)}
    </div>
  {/if}

  <div class="p-2 bg-blue-100 text-blue-800 text-xs font-mono text-center">
    Active Strategy: <span class="font-bold uppercase">Svelte stores</span>
  </div>

  <div class="flex-1 overflow-y-auto p-4">
    {#if $cartStore.items.length === 0}
      <p class="text-gray-500 text-center mt-10">Your cart is empty.</p>
    {:else}
      <div class="space-y-4">
        {#each $cartStore.items as item (item.id)}
          <div class="flex justify-between items-center border-b pb-2">
            <div>
              <p class="font-medium">{item.product?.name}</p>
              <p class="text-sm text-gray-500">${item.product?.price} x {item.quantity}</p>
            </div>
            <div class="flex items-center gap-3">
              <span class="font-bold">${((item.product?.price || 0) * item.quantity).toFixed(2)}</span>
              <button
                on:click={() => cartStore.removeFromCart(item.productId)}
                class="text-gray-500 hover:text-red-600"
                aria-label="Remove {item.product?.name}"
              >
                ×
              </button>
            </div>
          </div>
        {/each}
      </div>
    {/if}
  </div>

  <div class="p-4 border-t bg-gray-50 space-y-4">
    {#if $cartStore.items.length > 0}
      <div aria-live="polite" class="bg-white p-3 rounded border border-gray-200">
        {#if $cartPromoCode}
          <div class="flex justify-between items-center">
            <span class="text-green-700 font-medium">Code {$cartPromoCode} applied!</span>
            <button on:click={handleRemovePromo} class="text-red-600 text-xs underline">Remove</button>
          </div>
        {:else}
          <div class="flex gap-2">
            <input bind:value={promoInput} placeholder="Promo Code" class="flex-1 border rounded px-2 py-1 text-sm" />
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
          <p class="text-red-600 text-xs mt-1">Invalid code</p>
        {/if}
      </div>
    {/if}

    <div>
      <div class="flex justify-between items-center mb-1">
        <span class="text-gray-600">Subtotal:</span>
        <span class="font-medium">${$cartTotal.toFixed(2)}</span>
      </div>
      {#if $cartDiscount > 0}
        <div class="flex justify-between items-center mb-1 text-green-700">
          <span>Discount:</span>
          <span>-${$cartDiscount.toFixed(2)}</span>
        </div>
      {/if}
      <div class="flex justify-between items-center mt-2 pt-2 border-t">
        <span class="font-bold text-lg">Total:</span>
        <span class="font-bold text-xl text-green-700">${Math.max($cartTotal - $cartDiscount, 0).toFixed(2)}</span>
      </div>
    </div>

    <button class="w-full bg-green-700 text-white py-3 rounded-lg font-bold hover:bg-green-800">Checkout</button>
  </div>
</div>

{#if $cartOpen}
  <!-- svelte-ignore a11y_click_events_have_key_events a11y_no_static_element_interactions -->
  <div class="fixed inset-0 bg-black/50 z-40 transition-opacity duration-300" on:click={() => cartOpen.set(false)}></div>
{/if}
