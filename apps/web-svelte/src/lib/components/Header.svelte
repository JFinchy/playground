<script lang="ts">
  import { cartCount, cartStore } from '../stores/cart';
  import { cartOpen } from '../stores/ui';
  import { afterUpdate } from 'svelte';

  let renderCount = 0;
  let flash = false;
  let timeout: any;

  // Flash logic: 
  // We want to simulate the "Render Flash" whenever the RELEVANT data changes.
  // In Svelte, components don't "re-render" in the VDOM sense.
  // But update blocks run.
  
  // If we want to check if `Header` updates efficiently, we check `cartCount`.
  // If `cartCount` updates, this reactive block runs.
  $: {
    // Accessing $cartCount makes this block dependent on it.
    const _ = $cartCount;
    renderCount++;
    flash = true;
    if (timeout) clearTimeout(timeout);
    timeout = setTimeout(() => flash = false, 300);
  }

  // NOTE: If we subscribed to `$cartStore` (the whole object), this block 
  // would run every second when the timer ticks.
  // $: { const _ = $cartStore; ... } // Uncomment to test "Bad" performance
</script>

<header 
  class="bg-white border-b sticky top-0 z-10 transition-colors duration-300 {flash ? 'bg-yellow-200' : ''}"
>
  <div class="container mx-auto px-4 h-16 flex justify-between items-center">
    <div class="flex items-center gap-8">
      <h1 class="text-xl font-black tracking-tight text-blue-600">
        TechStore <span class="font-light text-gray-500">Svelte</span>
      </h1>
      <nav class="hidden md:flex gap-4">
        <a href="/products" class="text-sm font-medium text-gray-600 hover:text-blue-600">Shop</a>
      </nav>
    </div>

    <div class="flex items-center gap-4">
      <div class="text-[10px] text-gray-500 font-mono">
         Updates: {renderCount}
      </div>
      
      <button
        on:click={() => cartOpen.set(true)}
        id="open-cart"
        aria-label="Open cart"
        aria-labelledby="open-cart cart-count"
        class="relative p-2 text-gray-600 hover:text-blue-600 transition-colors group"
      >
        <div class="relative">
          <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
          </svg>
          {#if $cartCount > 0}
            <span id="cart-count" class="absolute -top-2 -right-2 bg-red-600 text-white text-[10px] font-bold h-5 w-5 flex items-center justify-center rounded-full shadow-sm border-2 border-white">
              {$cartCount}
            </span>
          {/if}
        </div>
      </button>
    </div>
  </div>
</header>
