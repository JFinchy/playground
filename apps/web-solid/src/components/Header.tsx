import { Component, createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { A } from '@solidjs/router';
import { usePlayground, Strategy, ApiStrategy } from '../context/PlaygroundContext';
import { cartStore, getCartCount } from '../lib/store';

interface HeaderProps {
  onOpenCart: () => void;
}

export const Header: Component<HeaderProps> = (props) => {
  const { strategy, setStrategy, apiStrategy, setApiStrategy } = usePlayground();
  const [renderCount, setRenderCount] = createSignal(0);
  const [flash, setFlash] = createSignal(false);

  // Simulate the "React Flash" and render count for demonstration
  // In Solid, we track the store specifically.
  createEffect(() => {
    // Track cart items length
    const _ = cartStore.items.length;
    
    setRenderCount(c => c + 1);
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 300);
    onCleanup(() => clearTimeout(t));
  });

  return (
    <header 
      class="bg-white border-b sticky top-0 z-10 transition-colors duration-300"
      classList={{ 'bg-yellow-200': flash() }}
    >
      <div class="container mx-auto px-4 h-16 flex justify-between items-center">
        <div class="flex items-center gap-8">
          <A href="/" class="flex items-center">
            <h1 class="text-xl font-black tracking-tight text-blue-600">
              TechStore <span class="font-light text-gray-500">Solid</span>
            </h1>
          </A>
          
          <nav class="hidden md:flex gap-4">
            <A href="/" class="text-sm font-medium text-gray-600 hover:text-blue-600">
              Shop
            </A>
          </nav>
        </div>

        <div class="flex items-center gap-4">
          {/* Controls */}
          <div class="flex items-center gap-2 text-xs">
            <div class="flex items-center gap-1 bg-purple-50 text-purple-900 p-1 rounded border border-purple-100">
              <span class="font-bold px-1">API</span>
              <select 
                aria-label="API"
                value={apiStrategy()} 
                onChange={(e) => setApiStrategy(e.currentTarget.value as ApiStrategy)}
                class="bg-transparent border-none focus:ring-0 text-purple-900 font-medium cursor-pointer"
              >
                <option value="REST">REST</option>
                <option value="TRPC">tRPC</option>
                <option value="GRAPHQL">GraphQL</option>
              </select>
            </div>

            <div class="flex items-center gap-1 bg-blue-50 text-blue-900 p-1 rounded border border-blue-100">
              <span class="font-bold px-1">STATE</span>
              <select 
                aria-label="Cart store"
                value={strategy()} 
                onChange={(e) => setStrategy(e.currentTarget.value as Strategy)}
                class="bg-transparent border-none focus:ring-0 text-blue-900 font-medium cursor-pointer"
              >
                <option value="context">Context</option>
                <option value="zustand">Zustand</option>
                <option value="query">Query</option>
              </select>
            </div>
          </div>

          {/* Cart Trigger */}
          <button 
            onClick={() => props.onOpenCart()}
            id="open-cart"
            aria-label="Open cart"
            aria-labelledby="open-cart cart-count"
            class="relative p-2 text-gray-600 hover:text-blue-600 transition-colors group"
          >
            <div class="relative">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
              </svg>
              <Show when={getCartCount() > 0}>
                <span id="cart-count" class="absolute -top-2 -right-2 bg-red-600 text-white text-[10px] font-bold h-5 w-5 flex items-center justify-center rounded-full shadow-sm border-2 border-white">
                  {getCartCount()}
                </span>
              </Show>
            </div>
          </button>
          
          <div class="text-[10px] text-gray-500 font-mono w-12 text-right">
             Renders: {renderCount()}
          </div>
        </div>
      </div>
    </header>
  );
};
