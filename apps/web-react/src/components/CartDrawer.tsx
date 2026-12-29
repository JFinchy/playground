import { useState } from "react";
import { clsx } from "clsx";
import {
  STRATEGIES, connected, strategyName, useCartActions, useCount, useItems, usePromo,
  useSecondsRemaining, useSubtotal,
} from "../cart";

/*
 * One component per thing read from the cart, so a selective store can re-render
 * just the one that changed. The timer is the test: only TimerBanner reads it.
 */

interface CartDrawerProps {
  isOpen: boolean;
  onClose: () => void;
}

const formatTime = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${(seconds % 60).toString().padStart(2, "0")}`;

const TimerBanner = connected(function TimerBanner() {
  const secondsRemaining = useSecondsRemaining();
  if (secondsRemaining === null) return null;
  return (
    <div className="bg-orange-100 text-orange-800 p-2 text-center font-bold text-sm">
      Time Remaining: {formatTime(secondsRemaining)}
    </div>
  );
});

const CartLines = connected(function CartLines() {
  const items = useItems();
  return (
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
  );
});

const PromoBox = connected(function PromoBox() {
  const [input, setInput] = useState("");
  const hasItems = useCount() > 0;
  const promo = usePromo();
  const { applyPromo, resetPromo } = useCartActions();
  if (!hasItems) return null;

  return (
    <div className="bg-white p-3 rounded border border-gray-200">
      {promo.code ? (
        <div className="flex justify-between items-center">
          <span className="text-green-600 font-medium">Code {promo.code} applied!</span>
          <button onClick={resetPromo} className="text-red-500 text-xs underline">Remove</button>
        </div>
      ) : (
        <div className="flex gap-2">
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Promo Code"
            className="flex-1 border rounded px-2 py-1 text-sm"
          />
          <button
            onClick={() => applyPromo(input)}
            disabled={promo.status === "validating"}
            className="bg-gray-800 text-white px-3 py-1 rounded text-sm disabled:opacity-50"
          >
            {promo.status === "validating" ? "..." : "Apply"}
          </button>
        </div>
      )}
      {promo.status === "invalid" && <p className="text-red-500 text-xs mt-1">Invalid code</p>}
    </div>
  );
});

const Totals = connected(function Totals() {
  const subtotal = useSubtotal();
  const { discount } = usePromo();
  return (
    <div>
      <div className="flex justify-between items-center mb-1">
        <span className="text-gray-600">Subtotal:</span>
        <span className="font-medium">${subtotal.toFixed(2)}</span>
      </div>
      {discount > 0 && (
        <div className="flex justify-between items-center mb-1 text-green-600">
          <span>Discount:</span>
          <span>-${discount.toFixed(2)}</span>
        </div>
      )}
      <div className="flex justify-between items-center mt-2 pt-2 border-t">
        <span className="font-bold text-lg">Total:</span>
        <span className="font-bold text-xl text-green-600">${(subtotal - discount).toFixed(2)}</span>
      </div>
    </div>
  );
});

export function CartDrawer({ isOpen, onClose }: CartDrawerProps) {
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

      <TimerBanner />

      <div className="p-2 bg-blue-100 text-blue-800 text-xs font-mono text-center">
        Active Strategy: <span className="font-bold uppercase">{STRATEGIES[strategyName]}</span>
      </div>

      <CartLines />

      <div className="p-4 border-t bg-gray-50 space-y-4">
        <PromoBox />
        <Totals />
        <button className="w-full bg-green-600 text-white py-3 rounded-lg font-bold hover:bg-green-700">
          Checkout
        </button>
      </div>
    </div>
  );
}
