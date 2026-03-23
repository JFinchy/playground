'use client';

import { useCartStore } from "@/lib/store";
import { Product } from "@techstore/types";

export function AddToCartButton({ product }: { product: Product }) {
  const addToCart = useCartStore((state) => state.addToCart);

  return (
    <button 
      onClick={() => addToCart(product)}
      className="bg-blue-600 text-white px-6 py-3 rounded-lg font-bold hover:bg-blue-700 transition-colors"
    >
      Add to Cart
    </button>
  );
}
