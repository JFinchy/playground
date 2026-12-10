<script lang="ts">
  import { page } from '$app/stores';
  import { cartStore } from '$lib/stores/cart';
  
  // Mock Data (In real app, use +page.server.ts)
  const product = {
    id: $page.params.id ?? "",
    name: `Product ${$page.params.id}`,
    description: "This is a detailed description of the product. Svelte makes it snappy!",
    price: 99.99,
    image: "https://placehold.co/600x400",
    stock: 10
  };
</script>

<div class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
  <div class="p-6">
    <a href="/" class="text-blue-600 hover:underline mb-6 inline-block">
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
          <button 
            on:click={() => cartStore.addToCart(product)}
            class="bg-blue-600 text-white px-6 py-3 rounded-lg font-bold hover:bg-blue-700 transition-colors w-full md:w-auto"
          >
            Add to Cart
          </button>
        </div>
      </div>
    </div>
  </div>
</div>
