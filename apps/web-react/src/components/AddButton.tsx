import type { Product } from "@techstore/types";
import { useCartActions } from "../cart";

/**
 * Its own component so that whatever a store's actions hook subscribes to (a
 * mutation's status, for TanStack Query) re-renders one button, not the grid.
 */
export function AddButton({ product }: { product: Product }) {
  const { add } = useCartActions();
  return (
    <button
      onClick={() => add(product)}
      className="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors active:scale-95"
    >
      Add
    </button>
  );
}
