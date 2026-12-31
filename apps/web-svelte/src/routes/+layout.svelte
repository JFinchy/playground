<script>
  import 'virtual:uno.css';
  import '../app.css';
  import { onMount } from 'svelte';
  import { initPerformanceTracker } from '@techstore/types';
  import { initDevtools } from '@techstore/devtools';
  import { initWebMcp } from '@techstore/webmcp/lazy';
  import Header from '$lib/components/Header.svelte';
  import CartDrawer from '$lib/components/CartDrawer.svelte';

  onMount(() => {
    initPerformanceTracker('svelte');
    initDevtools('svelte');
    void initWebMcp();
  });
</script>

<svelte:head><title>TechStore Svelte</title></svelte:head>

<div class="min-h-screen flex flex-col bg-gray-50 text-gray-900">
  <Header />
  <main class="flex-1 container mx-auto px-4 py-8">
    <slot />
  </main>
  <CartDrawer />
</div>