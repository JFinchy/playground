import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { scaleProducts, type Product } from "@techstore/types";
import { getApi } from "../lib/api";
import { useCartContext } from "../context/CartContext";
import { useCartStore } from "../lib/store";
import { useAddToCartMutation } from "../lib/cart-query";
import { usePlayground } from "../context/PlaygroundContext";
import { Link } from "@tanstack/react-router";

export function ProductList() {
  // Get strategy from global playground context
  const { strategy, apiStrategy } = usePlayground();

  const count = new URLSearchParams(window.location.search).get("count");
  const { data: catalogue, isLoading, error } = useQuery({
    queryKey: ["products", apiStrategy], // Include apiStrategy in key to re-fetch on change
    queryFn: () => getApi(apiStrategy).getProducts(),
  });
  const products = useMemo(() => scaleProducts(catalogue ?? [], count), [catalogue, count]);

  // Strategy 1: Context
  const { addItem: addItemContext } = useCartContext();

  // Strategy 2: Zustand
  const addItemZustand = useCartStore((state) => state.addItem);

  // Strategy 3: Query
  const { mutate: addItemQuery } = useAddToCartMutation();

  const handleAddToCart = (product: Product) => {
    switch (strategy) {
      case "context":
        addItemContext(product);
        break;
      case "zustand":
        addItemZustand(product);
        break;
      case "query":
        addItemQuery(product);
        break;
    }
  };

  if (isLoading) return <div className="p-4 text-center">Loading products...</div>;
  if (error) return <div className="p-4 text-center text-red-500">Error loading products. Is the API running?</div>;

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
      {products.map((product, index) => (
        <div key={`${product.id}-${index}`} className="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col">
          <Link to="/product/$productId" params={{ productId: product.id }} className="block h-48 overflow-hidden bg-gray-100 relative group">
             <img src={product.image} alt={product.name} className="w-full h-full object-cover transform group-hover:scale-105 transition-transform duration-300" />
          </Link>
          <div className="p-4 flex flex-col flex-1">
            <Link to="/product/$productId" params={{ productId: product.id }} className="block">
              <h3 className="font-bold text-gray-900 mb-1 hover:text-blue-600 transition-colors">{product.name}</h3>
            </Link>
            <p className="text-gray-500 text-sm line-clamp-2 mb-4 flex-1">{product.description}</p>
            <div className="flex justify-between items-center pt-2 border-t border-gray-50">
              <span className="font-bold text-lg text-gray-900">${product.price}</span>
              <button 
                onClick={() => handleAddToCart(product)}
                className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors active:scale-95"
              >
                Add
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
