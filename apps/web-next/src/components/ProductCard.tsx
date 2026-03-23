'use client';

import { Product } from "@techstore/types";
import { useCartStore } from "../lib/store";
import Link from "next/link";

interface ProductCardProps {
  product: Product;
}

export function ProductCard({ product }: ProductCardProps) {
  const addToCart = useCartStore((state) => state.addToCart);

  return (
    <div className="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col">
      <Link href={`/product/${product.id}`} className="block h-48 overflow-hidden bg-gray-100 relative">
        <img src={product.image} alt={product.name} className="w-full h-full object-cover transform hover:scale-105 transition-transform duration-300" />
      </Link>
      <div className="p-4 flex flex-col flex-1">
        <Link href={`/product/${product.id}`} className="block">
          <h3 className="font-bold text-gray-900 mb-1 hover:text-blue-600 transition-colors">{product.name}</h3>
        </Link>
        <p className="text-gray-500 text-sm line-clamp-2 mb-4 flex-1">{product.description}</p>
        <div className="flex justify-between items-center pt-2 border-t border-gray-50">
          <span className="font-bold text-lg text-gray-900">${product.price}</span>
          <button 
            onClick={() => addToCart(product)}
            className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors active:scale-95"
          >
            Add
          </button>
        </div>
      </div>
    </div>
  );
}
