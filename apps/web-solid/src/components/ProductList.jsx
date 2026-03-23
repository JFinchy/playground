import { addToCart } from '../lib/store';
import { A } from '@solidjs/router';
// Mock data
const PRODUCTS = [
    { id: "1", name: "Laptop", description: "High performance", price: 999, image: "https://placehold.co/300x200", stock: 10 },
    { id: "2", name: "Phone", description: "Smart and sleek", price: 699, image: "https://placehold.co/300x200", stock: 20 },
    { id: "3", name: "Tablet", description: "Portable power", price: 499, image: "https://placehold.co/300x200", stock: 15 },
];
export const ProductList = () => {
    return (<div class="grid grid-cols-1 lg:grid-cols-2 gap-6">
      {PRODUCTS.map((product) => (<div class="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col">
          <A href={`/product/${product.id}`} class="block h-48 overflow-hidden bg-gray-100 relative">
             <img src={product.image} alt={product.name} class="w-full h-full object-cover transform hover:scale-105 transition-transform duration-300"/>
          </A>
          <div class="p-4 flex flex-col flex-1">
            <A href={`/product/${product.id}`} class="block">
              <h3 class="font-bold text-gray-900 mb-1 hover:text-blue-600 transition-colors">{product.name}</h3>
            </A>
            <p class="text-gray-500 text-sm line-clamp-2 mb-4 flex-1">{product.description}</p>
            <div class="flex justify-between items-center pt-2 border-t border-gray-50">
              <span class="font-bold text-lg text-gray-900">${product.price}</span>
              <button onClick={() => addToCart(product)} class="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors active:scale-95">
                Add
              </button>
            </div>
          </div>
        </div>))}
    </div>);
};
