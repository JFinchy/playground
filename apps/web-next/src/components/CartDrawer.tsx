'use client';

import { useEffect, useRef, useState } from 'react';
import { useCartDrawer, useCartStore } from '@/lib/store';
import { useIsClient } from '@/lib/use-is-client';

const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, '0')}`;

/** While the cart is open: focus is inside it, the page behind is inert, Escape closes it. */
function holdFocus(drawer: HTMLElement, close: () => void) {
  const opener = document.activeElement as HTMLElement | null;
  const behind = drawer.parentElement!.querySelectorAll<HTMLElement>(':scope > header, :scope > main, :scope > section');
  behind.forEach((el) => (el.inert = true));
  // The first button is Close. The drawer is still sliding in: do not scroll to it.
  drawer.querySelector('button')!.focus({ preventScroll: true });
  const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
  document.addEventListener('keydown', onKey);
  return () => {
    document.removeEventListener('keydown', onKey);
    behind.forEach((el) => (el.inert = false));
    opener?.focus({ preventScroll: true });
  };
}

// Same drawer as web-react (storefront parity is checked by `pnpm parity`).
export function CartDrawer() {
  const isOpen = useCartDrawer((s) => s.isOpen);
  const setOpen = useCartDrawer((s) => s.setOpen);
  // The cart is persisted in localStorage, so render it as empty until hydrated.
  const mounted = useIsClient();
  const storedItems = useCartStore((s) => s.items);
  const items = mounted ? storedItems : [];
  const promoCode = useCartStore((s) => s.promoCode);
  const promoStatus = useCartStore((s) => s.promoStatus);
  const discount = useCartStore((s) => s.discount);
  const secondsRemaining = useCartStore((s) => s.secondsRemaining);
  const applyPromo = useCartStore((s) => s.applyPromo);
  const resetPromo = useCartStore((s) => s.resetPromo);
  const removeFromCart = useCartStore((s) => s.removeFromCart);
  const [promoInput, setPromoInput] = useState('');
  const drawer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (isOpen) return holdFocus(drawer.current!, () => setOpen(false));
  }, [isOpen, setOpen]);

  const total = items.reduce((sum, item) => sum + (item.product?.price || 0) * item.quantity, 0);

  return (
    <>
      <div
        ref={drawer}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cart-title"
        inert={!isOpen}
        className={`fixed inset-y-0 right-0 w-96 bg-white shadow-xl transform transition-transform duration-300 ease-in-out z-50 flex flex-col ${isOpen ? 'translate-x-0' : 'translate-x-full'}`}
      >
        <div className="p-4 border-b flex justify-between items-center bg-gray-50">
          <h2 id="cart-title" className="text-xl font-bold">Shopping Cart</h2>
          <button onClick={() => setOpen(false)} className="text-gray-500 hover:text-black">
            Close
          </button>
        </div>

        {mounted && secondsRemaining !== null && (
          <div className="bg-orange-100 text-orange-800 p-2 text-center font-bold text-sm">
            Time Remaining: {formatTime(secondsRemaining)}
          </div>
        )}

        <div className="p-2 bg-blue-100 text-blue-800 text-xs font-mono text-center">
          Active Strategy: <span className="font-bold uppercase">Zustand (client component)</span>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {items.length === 0 ? (
            <p className="text-gray-500 text-center mt-10">Your cart is empty.</p>
          ) : (
            <div className="space-y-4">
              {items.map((item) => (
                <div key={item.id} className="flex justify-between items-center border-b pb-2">
                  <div>
                    <p className="font-medium">{item.product?.name}</p>
                    <p className="text-sm text-gray-500">
                      ${item.product?.price} x {item.quantity}
                    </p>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="font-bold">${((item.product?.price || 0) * item.quantity).toFixed(2)}</span>
                    <button
                      onClick={() => removeFromCart(item.productId)}
                      className="text-gray-500 hover:text-red-600"
                      aria-label={`Remove ${item.product?.name}`}
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="p-4 border-t bg-gray-50 space-y-4">
          {items.length > 0 && (
            <div aria-live="polite" className="bg-white p-3 rounded border border-gray-200">
              {promoCode ? (
                <div className="flex justify-between items-center">
                  <span className="text-green-700 font-medium">Code {promoCode} applied!</span>
                  <button
                    onClick={() => {
                      resetPromo();
                      setPromoInput('');
                    }}
                    className="text-red-600 text-xs underline"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <div className="flex gap-2">
                  <input
                    value={promoInput}
                    onChange={(e) => setPromoInput(e.target.value)}
                    placeholder="Promo Code"
                    className="flex-1 border rounded px-2 py-1 text-sm"
                  />
                  <button
                    onClick={() => applyPromo(promoInput)}
                    disabled={promoStatus === 'validating'}
                    className="bg-gray-800 text-white px-3 py-1 rounded text-sm disabled:opacity-50"
                  >
                    {promoStatus === 'validating' ? '...' : 'Apply'}
                  </button>
                </div>
              )}
              {promoStatus === 'invalid' && <p className="text-red-600 text-xs mt-1">Invalid code</p>}
            </div>
          )}

          <div>
            <div className="flex justify-between items-center mb-1">
              <span className="text-gray-600">Subtotal:</span>
              <span className="font-medium">${total.toFixed(2)}</span>
            </div>
            {mounted && discount > 0 && (
              <div className="flex justify-between items-center mb-1 text-green-700">
                <span>Discount:</span>
                <span>-${discount.toFixed(2)}</span>
              </div>
            )}
            <div className="flex justify-between items-center mt-2 pt-2 border-t">
              <span className="font-bold text-lg">Total:</span>
              <span className="font-bold text-xl text-green-700">${Math.max(total - (mounted ? discount : 0), 0).toFixed(2)}</span>
            </div>
          </div>

          <button className="w-full bg-green-700 text-white py-3 rounded-lg font-bold hover:bg-green-800">Checkout</button>
        </div>
      </div>
      {isOpen && (
        <div className="fixed inset-0 bg-black/50 z-40 transition-opacity duration-300" onClick={() => setOpen(false)} />
      )}
    </>
  );
}
