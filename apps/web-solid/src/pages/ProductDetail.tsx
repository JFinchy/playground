import { Component, createResource, Show } from 'solid-js';
import { useParams, A } from '@solidjs/router';
import { addToCart } from '../lib/store';
import { usePlayground } from '../context/PlaygroundContext';
import { getApi } from '../lib/api';

// Same markup as web-react's ProductDetail (checked by `pnpm parity`).
const ProductDetail: Component = () => {
  const params = useParams();
  const { apiStrategy, strategy } = usePlayground();
  const [product] = createResource(
    () => [params.id, apiStrategy()] as const,
    ([id, api]) => getApi(api).getProduct(id ?? ""),
  );

  return (
    <Show
      when={!product.loading}
      fallback={<div class="p-8 text-center text-gray-500">Loading product details...</div>}
    >
      <Show
        when={!product.error && product()}
        fallback={<div class="p-8 text-center text-red-500">Product not found</div>}
      >
        {(p) => (
          <div class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
            <div class="p-6">
              <A href="/" class="text-blue-600 hover:text-blue-800 text-sm font-medium mb-6 inline-block">
                ← Back to Products
              </A>

              <div class="grid grid-cols-1 md:grid-cols-2 gap-8">
                <div class="bg-gray-100 rounded-lg aspect-square overflow-hidden">
                  <img src={p().image} alt={p().name} class="w-full h-full object-cover" />
                </div>

                <div class="flex flex-col">
                  <h1 class="text-3xl font-black text-gray-900 mb-2">{p().name}</h1>
                  <p class="text-2xl font-bold text-blue-600 mb-6">${p().price}</p>

                  <div class="prose prose-sm text-gray-600 mb-8">
                    <p>{p().description}</p>
                    <p>Stock: {p().stock}</p>
                  </div>

                  <div class="mt-auto">
                    <div class="bg-gray-50 p-4 rounded-lg border border-gray-100 mb-4">
                      <p class="text-sm font-medium text-gray-500 mb-2">
                        Active Strategy: <span class="text-gray-900 font-bold uppercase">{strategy()}</span>
                      </p>
                      <p class="text-xs text-gray-400">Adding to cart updates the {strategy()} store.</p>
                    </div>

                    <button
                      onClick={() => addToCart(p())}
                      class="w-full bg-blue-600 text-white py-3 px-6 rounded-lg font-bold text-lg hover:bg-blue-700 transition-colors active:scale-95 shadow-md hover:shadow-lg"
                    >
                      Add to Cart
                    </button>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </Show>
    </Show>
  );
};

export default ProductDetail;
