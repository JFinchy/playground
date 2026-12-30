import { Component, Show, createEffect, createSignal, onCleanup } from 'solid-js';
import { 
  cartStore, 
  removeFromCart, 
  getCartTotal, 
  applyPromo, 
  resetPromo,
} from '../lib/store';
import { usePlayground } from '../context/PlaygroundContext';

// Helper for formatting time
const formatTime = (seconds: number | null) => {
  if (seconds === null) return '';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}:${s.toString().padStart(2, '0')}`;
};

/** While the cart is open: focus is inside it, the page behind is inert, Escape closes it. */
function holdFocus(drawer: HTMLElement, close: () => void) {
  const opener = document.activeElement as HTMLElement | null;
  const behind = drawer.parentElement!.querySelectorAll<HTMLElement>(":scope > header, :scope > main, :scope > section");
  behind.forEach((el) => (el.inert = true));
  // The first button is Close. The drawer is still sliding in: do not scroll to it.
  drawer.querySelector("button")!.focus({ preventScroll: true });
  const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
  document.addEventListener("keydown", onKey);
  return () => {
    document.removeEventListener("keydown", onKey);
    behind.forEach((el) => (el.inert = false));
    opener?.focus({ preventScroll: true });
  };
}

interface CartDrawerProps {
  isOpen: () => boolean;
  onClose: () => void;
}

export const CartDrawer: Component<CartDrawerProps> = (props) => {
  const [promoInput, setPromoInput] = createSignal('');
  const { strategy } = usePlayground();

  let drawer!: HTMLDivElement;
  createEffect(() => {
    if (props.isOpen()) onCleanup(holdFocus(drawer, () => props.onClose()));
  });

  return (
    <div
      ref={drawer}
      role="dialog"
      aria-modal="true"
      aria-labelledby="cart-title"
      inert={!props.isOpen()}
      class="fixed inset-y-0 right-0 w-96 bg-white shadow-xl transform transition-transform duration-300 ease-in-out z-50 flex flex-col"
      classList={{ 'translate-x-0': props.isOpen(), 'translate-x-full': !props.isOpen() }}
    >
      <div class="p-4 border-b flex justify-between items-center bg-gray-50">
        <h2 id="cart-title" class="text-xl font-bold">Shopping Cart</h2>
        <button onClick={props.onClose} class="text-gray-500 hover:text-black">
          Close
        </button>
      </div>

      <Show when={cartStore.secondsRemaining !== null}>
        <div class="bg-orange-100 text-orange-800 p-2 text-center font-bold text-sm">
          Time Remaining: {formatTime(cartStore.secondsRemaining)}
        </div>
      </Show>

      <div class="p-2 bg-blue-100 text-blue-800 text-xs font-mono text-center">
        Active Strategy: <span class="font-bold uppercase">{strategy()}</span>
      </div>

      <div class="flex-1 overflow-y-auto p-4">
        <Show 
          when={cartStore.items.length > 0}
          fallback={<p class="text-gray-500 text-center mt-10">Your cart is empty.</p>}
        >
          <div class="space-y-4">
            {cartStore.items.map((item) => item.product && (
              <div class="flex justify-between items-center border-b pb-2">
                <div>
                  <p class="font-medium">{item.product.name}</p>
                  <p class="text-sm text-gray-500">
                    ${item.product.price} x {item.quantity}
                  </p>
                </div>
                <div class="flex items-center gap-4">
                  <div class="font-bold">
                    ${(item.product.price * item.quantity).toFixed(2)}
                  </div>
                  <button 
                    onClick={() => removeFromCart(item.productId)}
                    class="text-gray-500 hover:text-red-600"
                  >
                    ×
                  </button>
                </div>
              </div>
            ))}
          </div>
        </Show>
      </div>

      <div class="p-4 border-t bg-gray-50 space-y-4">
        {/* Promo Code Section */}
        <Show when={cartStore.items.length > 0}>
           <div aria-live="polite" class="bg-white p-3 rounded border border-gray-200">
             <Show when={cartStore.promoCode} fallback={
               <div class="flex gap-2">
                 <input 
                   value={promoInput()}
                   onInput={(e) => setPromoInput(e.currentTarget.value)}
                   placeholder="Promo Code"
                   class="flex-1 border rounded px-2 py-1 text-sm"
                 />
                 <button 
                   onClick={() => applyPromo(promoInput())}
                   disabled={cartStore.promoStatus === 'validating'}
                   class="bg-gray-800 text-white px-3 py-1 rounded text-sm disabled:opacity-50"
                 >
                   {cartStore.promoStatus === 'validating' ? '...' : 'Apply'}
                 </button>
               </div>
             }>
               <div class="flex justify-between items-center">
                 <span class="text-green-700 font-medium">Code {cartStore.promoCode} applied!</span>
                 <button onClick={resetPromo} class="text-red-600 text-xs underline">Remove</button>
               </div>
             </Show>
             <Show when={cartStore.promoStatus === 'invalid'}>
               <p class="text-red-600 text-xs mt-1">Invalid code</p>
             </Show>
           </div>
        </Show>

        <div>
          <div class="flex justify-between items-center mb-1">
            <span class="text-gray-600">Subtotal:</span>
            <span class="font-medium">${getCartTotal().toFixed(2)}</span>
          </div>
          <Show when={cartStore.discount > 0}>
            <div class="flex justify-between items-center mb-1 text-green-700">
              <span>Discount:</span>
              <span>-${cartStore.discount.toFixed(2)}</span>
            </div>
          </Show>
          <div class="flex justify-between items-center mt-2 pt-2 border-t">
            <span class="font-bold text-lg">Total:</span>
            <span class="font-bold text-xl text-green-700">${Math.max(getCartTotal() - cartStore.discount, 0).toFixed(2)}</span>
          </div>
        </div>
        
        <button class="w-full bg-green-700 text-white py-3 rounded-lg font-bold hover:bg-green-800">
          Checkout
        </button>
      </div>
    </div>
  );
};
