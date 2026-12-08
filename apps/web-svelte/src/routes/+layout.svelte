<script>
  import 'virtual:uno.css';
  import '../app.css';
  import { onMount } from 'svelte';
  import { initPerformanceTracker } from '@techstore/types';
  import { initDevtools } from '@techstore/devtools';
  import Header from '$lib/components/Header.svelte';
  import CartDrawer from '$lib/components/CartDrawer.svelte';

  onMount(() => {
    initPerformanceTracker('svelte');
    initDevtools('svelte');
  });
</script>

<div class="min-h-screen bg-gray-50 font-sans text-gray-800">
  <Header />
  <main class="max-w-7xl mx-auto p-4 py-6 grid grid-cols-1 md:grid-cols-3 gap-6">
    <div class="md:col-span-2">
      <slot />
    </div>
    <div class="md:col-span-1">
      <CartDrawer />
    </div>
  </main>
</div>