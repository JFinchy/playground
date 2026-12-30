<script lang="ts">
  import { scaleProducts, type Product } from '@techstore/types';
  import { page } from '$app/stores';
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
      products = scaleProducts(await res.json(), $page.url.searchParams.get('count'));
    } catch (e: any) {
      error = e.message;
    } finally {
      loading = false;
    }
  }

  fetchProducts();
</script>

<div class="flex-1">

  {#if loading}
    <div class="p-10 text-center text-gray-500">Loading products...</div>
  {:else if error}
    <div class="p-4 bg-red-50 text-red-700 rounded border border-red-200">Error loading products: {error}. Ensure API is running at http://localhost:3001</div>
  {:else}
    <h2 class="sr-only">Products</h2>
    <div class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
      {#each products as product, index (index)}
        <ProductCard {product} />
      {/each}
    </div>
  {/if}
</div>
