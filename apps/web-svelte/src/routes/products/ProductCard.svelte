<script lang="ts">
  import { cartStore } from '$lib/stores/cart';
  import type { Product } from '@techstore/types';

  export let product: Product;

  const FALLBACK = 'https://placehold.co/300x200?text=No+Image';

  function useFallback(event: Event) {
    const img = event.currentTarget as HTMLImageElement;
    // If the fallback fails too, asking for it again would loop for ever.
    if (img.src !== FALLBACK) img.src = FALLBACK;
  }
</script>

<div class="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col">
  <a href={`/product/${product.id}`} class="block h-48 w-full bg-gray-200 overflow-hidden">
    <img 
      src={product.image} 
      alt={product.name} 
      class="object-cover h-full w-full hover:scale-105 transition-transform duration-300" 
      on:error={useFallback}
    />
  </a>
  <div class="p-4 flex flex-col flex-1">
    <a href={`/product/${product.id}`} class="block">
      <h3 class="font-bold text-gray-900 mb-1 hover:text-blue-600 transition-colors">{product.name}</h3>
    </a>
    <p class="text-gray-500 text-sm line-clamp-2 mb-4 flex-1">{product.description}</p>
    <div class="flex justify-between items-center pt-2 border-t border-gray-50">
      <span class="font-bold text-lg text-gray-900">${product.price}</span>
      <button 
        on:click={() => cartStore.addToCart(product)}
        class="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors active:scale-95"
      >
        Add
      </button>
    </div>
  </div>
</div>
