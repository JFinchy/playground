import { Show, createSignal } from 'solid-js';
import { cartStore, removeFromCart, clearCart, getCartTotal, applyPromo, resetPromo } from '../lib/store';
// Helper for formatting time
const formatTime = (seconds) => {
    if (seconds === null)
        return '';
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
};
export const Cart = () => {
    const [promoInput, setPromoInput] = createSignal('');
    // Solid's fine-grained reactivity means we access store properties directly in the JSX.
    // The component won't re-render when `secondsRemaining` updates, 
    // only the text node inside `Show` or `div` will update!
    return (<div class="bg-white rounded-xl shadow-sm border border-gray-200 p-6 sticky top-6">
      <div class="flex justify-between items-center mb-6">
        <h2 class="text-xl font-bold text-gray-900">Your Cart</h2>
        <button class="text-sm text-red-600 hover:text-red-800" onClick={() => clearCart()}>
          Clear
        </button>
      </div>

      {/* Timer Display */}
      <Show when={cartStore.secondsRemaining !== null}>
        <div class="bg-orange-100 text-orange-800 p-2 text-center font-bold text-sm mb-4 rounded">
          Time Remaining: {formatTime(cartStore.secondsRemaining)}
        </div>
      </Show>

      <div class="space-y-4 mb-6">
        <Show when={cartStore.items.length > 0} fallback={<p class="text-gray-500 text-center py-8">Your cart is empty</p>}>
          {/* For loop over items */}
          {cartStore.items.map((item) => (<div class="flex justify-between items-center pb-4 border-b border-gray-100 last:border-0">
              <div>
                <h3 class="font-medium text-gray-900">{item.product?.name}</h3>
                <p class="text-sm text-gray-500">
                  ${item.product?.price} x {item.quantity}
                </p>
              </div>
              <div class="flex items-center gap-4">
                <span class="font-bold text-gray-900">
                  ${((item.product?.price || 0) * item.quantity).toFixed(2)}
                </span>
                <button onClick={() => removeFromCart(item.productId)} class="text-gray-400 hover:text-red-500">
                  ×
                </button>
              </div>
            </div>))}
        </Show>
      </div>

      {/* Promo Code */}
      <Show when={cartStore.items.length > 0}>
        <div class="mb-6 p-3 bg-gray-50 rounded border border-gray-100">
          <Show when={cartStore.promoCode} fallback={<div class="flex gap-2">
               <input type="text" placeholder="Promo Code" class="flex-1 border border-gray-300 rounded px-2 py-1 text-sm" value={promoInput()} onInput={(e) => setPromoInput(e.currentTarget.value)}/>
               <button onClick={() => applyPromo(promoInput())} disabled={cartStore.promoStatus === 'validating'} class="bg-gray-800 text-white px-3 py-1 rounded text-sm disabled:opacity-50">
                 {cartStore.promoStatus === 'validating' ? '...' : 'Apply'}
               </button>
             </div>}>
            <div class="flex justify-between items-center">
               <span class="text-green-600 font-medium text-sm">Code {cartStore.promoCode} applied!</span>
               <button onClick={resetPromo} class="text-red-500 text-xs underline">Remove</button>
            </div>
          </Show>
          <Show when={cartStore.promoStatus === 'invalid'}>
             <p class="text-red-500 text-xs mt-1">Invalid code</p>
          </Show>
        </div>
      </Show>

      <div class="space-y-2 border-t border-gray-200 pt-4">
        <div class="flex justify-between text-gray-600">
          <span>Subtotal</span>
          <span>${getCartTotal().toFixed(2)}</span>
        </div>
        <Show when={cartStore.discount > 0}>
          <div class="flex justify-between text-green-600">
            <span>Discount</span>
            <span>-${cartStore.discount.toFixed(2)}</span>
          </div>
        </Show>
        <div class="flex justify-between text-xl font-bold text-gray-900 pt-2">
          <span>Total</span>
          <span>${(getCartTotal() - cartStore.discount).toFixed(2)}</span>
        </div>
        <button class="w-full bg-blue-600 text-white py-3 rounded-lg font-bold hover:bg-blue-700 transition-colors mt-4">
          Checkout
        </button>
      </div>
    </div>);
};
