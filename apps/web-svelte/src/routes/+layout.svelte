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

<div class="min-h-screen flex flex-col bg-gray-50 text-gray-900">
  <Header />
  <main class="flex-1 container mx-auto px-4 py-8 grid grid-cols-1 md:grid-cols-3 gap-6">
    <div class="md:col-span-2">
      <slot />
    </div>
    <div class="md:col-span-1">
      <CartDrawer />
    </div>
  </main>
</div>