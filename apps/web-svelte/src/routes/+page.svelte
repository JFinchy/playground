<script lang="ts">
  import type { Product } from '@techstore/types';
  import ProductCard from './products/ProductCard.svelte';

  let products: Product[] = [];
  let error: string | null = null;
  let loading: boolean = true;

  async function fetchProducts() {
    try {
      const res = await fetch('http://localhost:3001/products');
      if (!res.ok) {
        throw new Error('Failed to fetch products');
      }
      products = await res.json();
    } catch (e: any) {
      error = e.message;
    } finally {
      loading = false;
    }
  }

  fetchProducts();
</script>

<div class="flex-1">
  <div class="flex items-center justify-between mb-4">
    <h2 class="text-xl font-bold">Products</h2>
  </div>

  {#if loading}
    <div class="p-10 text-center text-gray-500">Loading products...</div>
  {:else if error}
    <div class="p-4 bg-red-50 text-red-600 rounded border border-red-200">Error loading products: {error}. Ensure API is running at http://localhost:3001</div>
  {:else}
    <div class="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-4">
      {#each products as product (product.id)}
        <ProductCard {product} />
      {/each}
    </div>
  {/if}
</div>
