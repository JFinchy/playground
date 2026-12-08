import { useState, useEffect } from "react";
import { useCartContext } from "../context/CartContext";
import { useCartStore, CartItem, PromoStatus } from "../lib/store";
import { useCartQuery } from "../lib/cart-query";
import { clsx } from "clsx";

type Strategy = "context" | "zustand" | "query";

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  strategy: Strategy;
}

export function CartDrawer({ isOpen, onClose, strategy }: CartDrawerProps) {
  const [promoInput, setPromoInput] = useState("");

  // Context
  const contextCart = useCartContext();

  // Zustand
  const zustandState = useCartStore();

  // Query
  const { data: queryCart } = useCartQuery();

  // Select logic based on strategy
  let items: CartItem[] = [];
  let total = 0;
  let promoCode: string | null = null;
  let discount = 0;
  let promoStatus: PromoStatus = 'idle';
  let secondsRemaining: number | null = null;
  let applyPromo: ((code: string) => Promise<void>) | null = null;
  let resetPromo: (() => void) | null = null;

  if (strategy === "context") {
    items = contextCart.items;
    total = contextCart.total;
    promoCode = contextCart.promoCode;
    discount = contextCart.discount;
    promoStatus = contextCart.promoStatus;
    secondsRemaining = contextCart.secondsRemaining;
    applyPromo = contextCart.applyPromo;
    resetPromo = contextCart.resetPromo;
  } else if (strategy === "zustand") {
    items = zustandState.items;
    total = zustandState.total;
    promoCode = zustandState.promoCode;
    discount = zustandState.discount;
    promoStatus = zustandState.promoStatus;
    secondsRemaining = zustandState.secondsRemaining;
    applyPromo = zustandState.applyPromo;
    resetPromo = zustandState.resetPromo;
  } else if (strategy === "query") {
    items = queryCart?.items || [];
    total = queryCart?.total || 0;
    // Query strategy doesn't support these features in this demo
  }

  // Zustand Timer Effect (Context handles its own timer in Provider).
  // Keyed on whether a timer is running, not on every tick.
  const timerActive = secondsRemaining !== null;
  useEffect(() => {
    if (strategy === "zustand" && timerActive) {
      const interval = setInterval(() => {
        useCartStore.getState().tickTimer();
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [strategy, timerActive]);

  const handleApplyPromo = () => {
    if (applyPromo) applyPromo(promoInput);
  };

  const formatTime = (seconds: number) => {
    const m = Math.floor(seconds / 60);
    const s = seconds % 60;
    return `${m}:${s.toString().padStart(2, '0')}`;
  };

  return (
    <div
      className={clsx(
        "fixed inset-y-0 right-0 w-96 bg-white shadow-xl transform transition-transform duration-300 ease-in-out z-50 flex flex-col",
        isOpen ? "translate-x-0" : "translate-x-full"
      )}
    >
      <div className="p-4 border-b flex justify-between items-center bg-gray-50">
        <h2 className="text-xl font-bold">Shopping Cart</h2>
        <button onClick={onClose} className="text-gray-500 hover:text-black">
          Close
        </button>
      </div>

      {secondsRemaining !== null && (
        <div className="bg-orange-100 text-orange-800 p-2 text-center font-bold text-sm">
          Time Remaining: {formatTime(secondsRemaining)}
        </div>
      )}

      <div className="p-2 bg-blue-100 text-blue-800 text-xs font-mono text-center">
        Active Strategy: <span className="font-bold uppercase">{strategy}</span>
      </div>

      <div className="flex-1 overflow-y-auto p-4">
        {items.length === 0 ? (
          <p className="text-gray-500 text-center mt-10">Your cart is empty.</p>
        ) : (
          <div className="space-y-4">
            {items.map((item) => (
              <div key={item.product.id} className="flex justify-between items-center border-b pb-2">
                <div>
                  <p className="font-medium">{item.product.name}</p>
                  <p className="text-sm text-gray-500">
                    ${item.product.price} x {item.quantity}
                  </p>
                </div>
                <div className="font-bold">
                  ${(item.product.price * item.quantity).toFixed(2)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="p-4 border-t bg-gray-50 space-y-4">
        {/* Promo Code Section */}
        {items.length > 0 && strategy !== 'query' && (
           <div className="bg-white p-3 rounded border border-gray-200">
             {promoCode ? (
               <div className="flex justify-between items-center">
                 <span className="text-green-600 font-medium">Code {promoCode} applied!</span>
                 <button onClick={() => resetPromo?.()} className="text-red-500 text-xs underline">Remove</button>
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
                   onClick={handleApplyPromo}
                   disabled={promoStatus === 'validating'}
                   className="bg-gray-800 text-white px-3 py-1 rounded text-sm disabled:opacity-50"
                 >
                   {promoStatus === 'validating' ? '...' : 'Apply'}
                 </button>
               </div>
             )}
             {promoStatus === 'invalid' && <p className="text-red-500 text-xs mt-1">Invalid code</p>}
           </div>
        )}

        <div>
          <div className="flex justify-between items-center mb-1">
            <span className="text-gray-600">Subtotal:</span>
            <span className="font-medium">${total.toFixed(2)}</span>
          </div>
          {discount > 0 && (
            <div className="flex justify-between items-center mb-1 text-green-600">
              <span>Discount:</span>
              <span>-${discount.toFixed(2)}</span>
            </div>
          )}
          <div className="flex justify-between items-center mt-2 pt-2 border-t">
            <span className="font-bold text-lg">Total:</span>
            <span className="font-bold text-xl text-green-600">${(total - discount).toFixed(2)}</span>
          </div>
        </div>
        
        <button className="w-full bg-green-600 text-white py-3 rounded-lg font-bold hover:bg-green-700">
          Checkout
        </button>
      </div>
    </div>
  );
}
