import { Component, createMemo, createResource, For, Show } from 'solid-js';
import { addToCart } from '../lib/store';
import { usePlayground } from '../context/PlaygroundContext';
import { getApi } from '../lib/api';
import { A } from '@solidjs/router';
import { scaleProducts } from '@techstore/types';

export const ProductList: Component = () => {
  const { apiStrategy } = usePlayground();

  // Create a resource that re-fetches when apiStrategy changes
  const [catalogue] = createResource(apiStrategy, (strategy) => getApi(strategy).getProducts());
  const count = new URLSearchParams(window.location.search).get('count');
  const products = createMemo(() => scaleProducts(catalogue.error ? [] : catalogue() ?? [], count));

  return (
    <Show 
      when={!catalogue.loading}
      fallback={<div class="p-4 text-center">Loading products...</div>}
    >
      <Show 
        when={!catalogue.error}
        fallback={<div class="p-4 text-center text-red-600">Error loading products. Is the API running?</div>}
      >
        <h2 class="sr-only">Products</h2>
        <div class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
          <For each={products()}>
            {(product) => (
              <div class="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col">
                <A href={`/product/${product.id}`} class="block h-48 overflow-hidden bg-gray-100 relative group">
                   <img src={product.image} alt={product.name} class="w-full h-full object-cover transform hover:scale-105 transition-transform duration-300" />
                </A>
                <div class="p-4 flex flex-col flex-1">
                  <A href={`/product/${product.id}`} class="block">
                    <h3 class="font-bold text-gray-900 mb-1 hover:text-blue-600 transition-colors">{product.name}</h3>
                  </A>
                  <p class="text-gray-500 text-sm line-clamp-2 mb-4 flex-1">{product.description}</p>
                  <div class="flex justify-between items-center pt-2 border-t border-gray-50">
                    <span class="font-bold text-lg text-gray-900">${product.price}</span>
                    <button 
                      onClick={() => addToCart(product)}
                      class="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors active:scale-95"
                    >
                      Add
                    </button>
                  </div>
                </div>
              </div>
            )}
          </For>
        </div>
      </Show>
    </Show>
  );
};