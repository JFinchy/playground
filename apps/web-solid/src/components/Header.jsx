import { createEffect, createSignal, onCleanup, Show } from 'solid-js';
import { cartStore } from '../lib/store';
export const Header = () => {
    const [renderCount, setRenderCount] = createSignal(0);
    const [flash, setFlash] = createSignal(false);
    // In Solid, this component function only runs ONCE!
    // So renderCount would theoretically never increment unless we force it.
    // But to simulate the "React Flash", we can track a signal.
    // However, the point is to show it DOESN'T re-render.
    // So let's just log when the effect runs due to cart changes.
    // We can track `cartStore.items.length` and flash when it changes.
    createEffect(() => {
        // Accessing cartStore.items.length makes this effect dependent on it.
        const _ = cartStore.items.length;
        setRenderCount(c => c + 1);
        setFlash(true);
        const t = setTimeout(() => setFlash(false), 300);
        onCleanup(() => clearTimeout(t));
    });
    return (<header class="bg-white shadow-sm p-4 border-b border-gray-200 transition-colors duration-300" classList={{ 'bg-yellow-200': flash() }}>
      <div class="max-w-7xl mx-auto flex justify-between items-center">
        <h1 class="text-2xl font-bold text-blue-600">TechStore <span class="font-light text-gray-400">Solid</span></h1>
        
        <div class="flex items-center gap-4">
          <div class="text-xs text-gray-400 font-mono">
             Effect Runs: {renderCount()}
          </div>
          <button class="relative p-2 text-gray-600 hover:text-blue-600 transition-colors group">
            <div class="relative">
              <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"/>
              </svg>
              {/*
           Solid: This text node updates independently!
           The Header component does NOT re-run.
        */}
              <Show when={cartStore.items.length > 0}>
                <span class="absolute -top-2 -right-2 bg-red-500 text-white text-[10px] font-bold h-5 w-5 flex items-center justify-center rounded-full shadow-sm border-2 border-white">
                  {cartStore.items.reduce((acc, item) => acc + item.quantity, 0)}
                </span>
              </Show>
            </div>
          </button>
        </div>
      </div>
    </header>);
};
