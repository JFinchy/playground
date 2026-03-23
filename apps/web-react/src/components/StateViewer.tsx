import React from "react";
import { useCartContext } from "../context/CartContext";
import { useCartStore } from "../lib/store";
import { useCartQuery } from "../lib/cart-query";
import { Strategy } from "../context/PlaygroundContext";
import { Product } from "@techstore/types";

interface StateDisplayProps {
  label: string;
  items: Array<{ product: Product; quantity: number }>;
  total: number;
  isActive: boolean;
}

const StateDisplay: React.FC<StateDisplayProps> = ({ label, items, total, isActive }) => (
  <div className={`p-4 rounded-lg shadow-sm ${isActive ? 'bg-blue-50 border-blue-200 border-2' : 'bg-gray-50 border-gray-200 border'}`}>
    <h3 className={`font-bold text-lg mb-2 ${isActive ? 'text-blue-700' : 'text-gray-700'}`}>
      {label}
      {isActive && <span className="ml-2 text-xs bg-blue-500 text-white px-2 py-1 rounded-full">Active</span>}
    </h3>
    <div className="text-sm text-gray-800">
      <p className="font-medium">Total Items: <span className="font-semibold">{items.reduce((sum, item) => sum + item.quantity, 0)}</span></p>
      <p className="font-medium">Total Price: <span className="font-semibold">${total.toFixed(2)}</span></p>
      {items.length > 0 && (
        <div className="mt-2 text-xs max-h-24 overflow-y-auto bg-white p-2 rounded-md border border-gray-100">
          <p className="font-semibold mb-1 text-gray-600">Items:</p>
          <ul className="list-disc list-inside space-y-0.5">
            {items.map((item) => (
              <li key={item.product.id}>{item.product.name} x {item.quantity} (${(item.product.price * item.quantity).toFixed(2)})</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  </div>
);

interface StateViewerProps {
  activeStrategy: Strategy;
}

export const StateViewer: React.FC<StateViewerProps> = ({ activeStrategy }) => {
  const contextCart = useCartContext();
  const zustandCart = useCartStore();
  const { data: queryCartData } = useCartQuery();

  // TanStack Query might not have data immediately, so provide defaults
  const queryCart = queryCartData || { items: [], total: 0 };

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
      <StateDisplay
        label="React Context Cart"
        items={contextCart.items}
        total={contextCart.total}
        isActive={activeStrategy === "context"}
      />
      <StateDisplay
        label="Zustand Cart"
        items={zustandCart.items}
        total={zustandCart.total}
        isActive={activeStrategy === "zustand"}
      />
      <StateDisplay
        label="TanStack Query Cart (Simulated)"
        items={queryCart.items}
        total={queryCart.total}
        isActive={activeStrategy === "query"}
      />
    </div>
  );
};
