'use client';

import { useCartStore } from "@/lib/store";
import { Product } from "@techstore/types";

export function AddToCartButton({ product }: { product: Product }) {
  const addToCart = useCartStore((state) => state.addToCart);

  return (
    <button 
      onClick={() => addToCart(product)}
      className="w-full bg-blue-600 text-white py-3 px-6 rounded-lg font-bold text-lg hover:bg-blue-700 transition-colors active:scale-95 shadow-md hover:shadow-lg"
    >
      Add to Cart
    </button>
  );
}
