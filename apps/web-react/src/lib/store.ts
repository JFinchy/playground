import { create } from "zustand";
import { persist } from "zustand/middleware";
import { Product } from "@techstore/types";

export interface CartItem {
  product: Product;
  quantity: number;
}

export type PromoStatus = 'idle' | 'validating' | 'valid' | 'invalid';

interface CartState {
  items: CartItem[];
  total: number;
  promoCode: string | null;
  discount: number;
  promoStatus: PromoStatus;
  secondsRemaining: number | null;
  
  addItem: (product: Product) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
  applyPromo: (code: string) => Promise<void>;
  resetPromo: () => void;
  startTimer: () => void;
  tickTimer: () => void;
  resetTimer: () => void;
}

const INITIAL_TIMER = 300; // 5 minutes

export const useCartStore = create<CartState>()(
  persist(
    (set) => ({
      items: [],
      total: 0,
      promoCode: null,
      discount: 0,
      promoStatus: 'idle',
      secondsRemaining: null,

      addItem: (product) =>
        set((state) => {
          const existingItemIndex = state.items.findIndex(
            (item) => item.product.id === product.id
          );

          let newItems;
          if (existingItemIndex > -1) {
            newItems = state.items.map((item, index) =>
              index === existingItemIndex
                ? { ...item, quantity: item.quantity + 1 }
                : item
            );
          } else {
            newItems = [...state.items, { product, quantity: 1 }];
          }

          const shouldStartTimer = state.items.length > 0 && state.secondsRemaining === null;

          return {
            items: newItems,
            total: newItems.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
            secondsRemaining: shouldStartTimer ? INITIAL_TIMER : (state.secondsRemaining ?? INITIAL_TIMER),
          };
        }),

      removeItem: (productId) =>
        set((state) => {
          const newItems = state.items.filter((item) => item.product.id !== productId);
          return {
            items: newItems,
            total: newItems.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
          };
        }),

      clearCart: () => set({ 
        items: [], 
        total: 0, 
        promoCode: null, 
        discount: 0, 
        promoStatus: 'idle',
        secondsRemaining: null 
      }),

      applyPromo: async (code: string) => {
        set({ promoStatus: 'validating' });
        
        // Simulate API call
        await new Promise(resolve => setTimeout(resolve, 1000));

        // Get current total for validation (using get() would be better but set((state) => ...) works too)
        set((state) => {
           if (code.toUpperCase() === 'SAVE10') {
             return { 
               promoCode: 'SAVE10',
               discount: state.total * 0.1,
               promoStatus: 'valid'
             };
           } else if (code.toUpperCase() === 'MINUS20') {
             return { 
               promoCode: 'MINUS20',
               discount: 20,
               promoStatus: 'valid'
             };
           } else {
             return { promoStatus: 'invalid', promoCode: null, discount: 0 };
           }
        });
      },

      resetPromo: () => set({ promoCode: null, discount: 0, promoStatus: 'idle' }),

      startTimer: () => set({ secondsRemaining: INITIAL_TIMER }),
      
      tickTimer: () => set((state) => {
        if (state.secondsRemaining === null) return {};
        if (state.secondsRemaining <= 0) {
          return { items: [], total: 0, secondsRemaining: null, promoCode: null, discount: 0 };
        }
        return { secondsRemaining: state.secondsRemaining - 1 };
      }),

      resetTimer: () => set({ secondsRemaining: null }),
    }),
    {
      name: 'cart-storage-zustand',
      partialize: (state) => ({ 
        items: state.items, 
        total: state.total,
        promoCode: state.promoCode,
        discount: state.discount,
        secondsRemaining: state.secondsRemaining 
      }),
    }
  )
);
