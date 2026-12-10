<script lang="ts">
  import { cartStore } from '$lib/stores/cart';
  import type { PageData } from './$types';

  export let data: PageData;
  $: product = data.product;
</script>

<!-- Same markup as web-react's ProductDetail (checked by `pnpm parity`). -->
{#if !product}
  <div class="p-8 text-center text-red-500">Product not found</div>
{:else}
  <div class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
    <div class="p-6">
      <a href="/" class="text-blue-600 hover:text-blue-800 text-sm font-medium mb-6 inline-block">
        ← Back to Products
      </a>

      <div class="grid grid-cols-1 md:grid-cols-2 gap-8">
        <div class="bg-gray-100 rounded-lg aspect-square overflow-hidden">
          <img src={product.image} alt={product.name} class="w-full h-full object-cover" />
        </div>

        <div class="flex flex-col">
          <h1 class="text-3xl font-black text-gray-900 mb-2">{product.name}</h1>
          <p class="text-2xl font-bold text-blue-600 mb-6">${product.price}</p>

          <div class="prose prose-sm text-gray-600 mb-8">
            <p>{product.description}</p>
            <p>Stock: {product.stock}</p>
          </div>

          <div class="mt-auto">
            <div class="bg-gray-50 p-4 rounded-lg border border-gray-100 mb-4">
              <p class="text-sm font-medium text-gray-500 mb-2">
                Active Strategy: <span class="text-gray-900 font-bold uppercase">Svelte stores</span>
              </p>
              <p class="text-xs text-gray-400">Adding to cart updates the Svelte stores.</p>
            </div>

            <button
              on:click={() => product && cartStore.addToCart(product)}
              class="w-full bg-blue-600 text-white py-3 px-6 rounded-lg font-bold text-lg hover:bg-blue-700 transition-colors active:scale-95 shadow-md hover:shadow-lg"
            >
              Add to Cart
            </button>
          </div>
        </div>
      </div>
    </div>
  </div>
{/if}
