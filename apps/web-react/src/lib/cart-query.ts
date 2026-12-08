import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Product } from "@techstore/types";
import { CartItem } from "./store";

// Mock server state for now (simulation)
const serverCart: CartItem[] = [];

// Simulated API calls
const fetchCart = async (): Promise<{ items: CartItem[]; total: number }> => {
  // Simulate network delay
  await new Promise((resolve) => setTimeout(resolve, 500));
  const total = serverCart.reduce((sum, item) => sum + item.product.price * item.quantity, 0);
  return { items: [...serverCart], total };
};

const addToCart = async (product: Product): Promise<void> => {
  // Simulate network delay
  await new Promise((resolve) => setTimeout(resolve, 1000));
  
  // Simulate random failure
  if (product.name.toLowerCase().includes("fail")) {
    throw new Error("Failed to add item to cart (Simulated Error)");
  }

  const existingItemIndex = serverCart.findIndex((item) => item.product.id === product.id);
  if (existingItemIndex > -1) {
    serverCart[existingItemIndex].quantity += 1;
  } else {
    serverCart.push({ product, quantity: 1 });
  }
};

export function useCartQuery() {
  return useQuery({
    queryKey: ["cart"],
    queryFn: fetchCart,
  });
}

export function useAddToCartMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: addToCart,
    onMutate: async (newProduct) => {
      // Cancel any outgoing refetches (so they don't overwrite our optimistic update)
      await queryClient.cancelQueries({ queryKey: ["cart"] });

      // Snapshot the previous value
      const previousCart = queryClient.getQueryData<{ items: CartItem[]; total: number }>(["cart"]);

      // Optimistically update to the new value
      queryClient.setQueryData<{ items: CartItem[]; total: number }>(["cart"], (old) => {
        const currentItems = old?.items ? [...old.items] : [];
        const existingItemIndex = currentItems.findIndex(
          (item) => item.product.id === newProduct.id
        );

        if (existingItemIndex > -1) {
          // Clone item to avoid mutation
          currentItems[existingItemIndex] = {
            ...currentItems[existingItemIndex],
            quantity: currentItems[existingItemIndex].quantity + 1,
          };
        } else {
          currentItems.push({ product: newProduct, quantity: 1 });
        }

        const newTotal = currentItems.reduce(
          (sum, item) => sum + item.product.price * item.quantity, 
          0
        );

        return { items: currentItems, total: newTotal };
      });

      // Return a context object with the snapshotted value
      return { previousCart };
    },
    onError: (_err, _newProduct, context) => {
      // If the mutation fails, use the context returned from onMutate to roll back
      if (context?.previousCart) {
        queryClient.setQueryData(["cart"], context.previousCart);
      }
    },
    onSettled: () => {
      // Always refetch after error or success:
      queryClient.invalidateQueries({ queryKey: ["cart"] });
    },
  });
}
