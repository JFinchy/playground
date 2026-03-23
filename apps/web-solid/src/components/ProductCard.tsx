import type { Component } from 'solid-js';
import { Product } from '@techstore/types';
import { addToCart } from '../lib/store';

interface Props {
  product: Product;
}

export const ProductCard: Component<Props> = (props) => {
  return (
    <div class="border border-gray-200 rounded-lg p-4 flex flex-col gap-2 shadow-sm hover:shadow-md transition-shadow bg-white">
      <div class="h-40 bg-gray-100 rounded-md mb-2 overflow-hidden flex items-center justify-center relative">
        <img 
            src={props.product.image} 
            alt={props.product.name} 
            class="object-cover h-full w-full" 
            onError={(e) => (e.currentTarget.src = 'https://placehold.co/300x200?text=No+Image')} 
        />
      </div>
      <h3 class="font-bold text-lg">{props.product.name}</h3>
      <p class="text-sm text-gray-500 line-clamp-2">{props.product.description}</p>
      <div class="mt-auto flex justify-between items-center pt-2">
        <span class="font-bold text-green-600">${props.product.price.toFixed(2)}</span>
        <button
          class="bg-blue-600 text-white px-3 py-1 rounded hover:bg-blue-700 active:scale-95 transition-transform cursor-pointer"
          onClick={() => addToCart(props.product)}
        >
          Add to Cart
        </button>
      </div>
    </div>
  );
};
