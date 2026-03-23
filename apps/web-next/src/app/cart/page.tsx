'use client';

import { useCartStore } from '../../lib/store';
import Link from 'next/link';

export default function CartPage() {
  const cartItems = useCartStore((state) => state.items);
  const removeFromCart = useCartStore((state) => state.removeFromCart);
  const clearCart = useCartStore((state) => state.clearCart);
  const cartTotal = useCartStore((state) => state.getCartTotal());
  const cartCount = useCartStore((state) => state.getCartCount());

  return (
    <div className="border border-gray-200 rounded-lg p-4 bg-white shadow-sm h-fit sticky top-4 min-w-[300px]">
      <h2 className="text-xl font-bold mb-4 flex justify-between items-center">
        <span>Shopping Cart</span>
        <span className="text-sm bg-blue-100 text-blue-800 px-2 py-1 rounded-full">{cartCount}</span>
      </h2>

      <div className="flex flex-col gap-4 max-h-[60vh] overflow-y-auto mb-4">
        {cartItems.length === 0 ? (
          <div className="text-gray-500 text-center py-8">
            Your cart is empty. <br />
            <Link href="/" className="text-blue-600 hover:underline">
              Start shopping!
            </Link>
          </div>
        ) : (
          cartItems.map((item) => (
            <div key={item.id} className="flex gap-3 border-b border-gray-100 pb-3 last:border-0 last:pb-0">
              <div className="w-16 h-16 bg-gray-100 rounded overflow-hidden shrink-0">
                <img src={item.product?.image} className="w-full h-full object-cover" alt={item.product?.name} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="font-medium line-clamp-1 text-sm">{item.product?.name}</div>
                <div className="text-xs text-gray-500 mt-1">
                  Qty: {item.quantity} x ${item.product?.price}
                </div>
                <button
                  className="text-xs text-red-500 hover:text-red-700 underline mt-1 cursor-pointer"
                  onClick={() => removeFromCart(item.productId)}
                >
                  Remove
                </button>
              </div>
              <div className="font-bold text-sm">${((item.product?.price || 0) * item.quantity).toFixed(2)}</div>
            </div>
          ))
        )}
      </div>

      {cartItems.length > 0 && (
        <div className="border-t border-gray-200 pt-4 mt-auto">
          <div className="flex justify-between items-center text-lg font-bold mb-4">
            <span>Total:</span>
            <span>${cartTotal.toFixed(2)}</span>
          </div>
          <button className="w-full bg-green-600 text-white py-2 rounded font-bold hover:bg-green-700 active:scale-95 transition-transform mb-2 cursor-pointer">
            Checkout
          </button>
          <button onClick={clearCart} className="w-full text-gray-500 text-sm hover:text-gray-700 underline cursor-pointer">
            Clear Cart
          </button>
        </div>
      )}
    </div>
  );
}
