import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { Product, CartItem } from '@techstore/types';

export type PromoStatus = 'idle' | 'validating' | 'valid' | 'invalid';

interface CartState {
  items: CartItem[];
  promoCode: string | null;
  discount: number;
  promoStatus: PromoStatus;
  secondsRemaining: number | null;

  addToCart: (product: Product) => void;
  removeFromCart: (productId: string) => void;
  clearCart: () => void;
  
  applyPromo: (code: string) => Promise<void>;
  resetPromo: () => void;
  
  startTimer: () => void;
  tickTimer: () => void;
  
  getCartTotal: () => number;
  getCartCount: () => number;
}

const INITIAL_TIMER = 300; // 5 minutes

export const useCartStore = create<CartState>()(
  persist(
    (set, get) => ({
      items: [],
      promoCode: null,
      discount: 0,
      promoStatus: 'idle',
      secondsRemaining: null,

      addToCart: (product) =>
        set((state) => {
          // Start timer on first add if not running
          const shouldStartTimer = state.items.length === 0 && state.secondsRemaining === null;
          
          const existingItem = state.items.find((item) => item.productId === product.id);
          const newItems = existingItem
            ? state.items.map((item) =>
                item.productId === product.id
                  ? { ...item, quantity: item.quantity + 1 }
                  : item
              )
            : [...state.items, { id: crypto.randomUUID(), productId: product.id, quantity: 1, product }];

          return {
            items: newItems,
            secondsRemaining: shouldStartTimer ? INITIAL_TIMER : state.secondsRemaining,
          };
        }),

      removeFromCart: (productId) =>
        set((state) => ({
          items: state.items.filter((item) => item.productId !== productId),
        })),

      clearCart: () => set({ 
        items: [], 
        promoCode: null, 
        discount: 0, 
        promoStatus: 'idle', 
        secondsRemaining: null 
      }),

      applyPromo: async (code: string) => {
        set({ promoStatus: 'validating' });
        
        // Simulate API call
        await new Promise(resolve => setTimeout(resolve, 1000));
        
        // The reservation may have expired meanwhile, which resets the promo.
        if (get().promoStatus !== 'validating') return;
        const total = get().getCartTotal();
        const entered = code.trim().toUpperCase();

        if (entered === 'SAVE10') {
           set({ 
             promoCode: 'SAVE10',
             discount: total * 0.1,
             promoStatus: 'valid'
           });
        } else if (entered === 'MINUS20') {
           set({ 
             promoCode: 'MINUS20',
             discount: Math.min(20, total),
             promoStatus: 'valid'
           });
        } else {
          set({ promoStatus: 'invalid', promoCode: null, discount: 0 });
        }
      },

      resetPromo: () => set({ promoCode: null, discount: 0, promoStatus: 'idle' }),

      startTimer: () => set({ secondsRemaining: INITIAL_TIMER }),
      
      tickTimer: () => set((state) => {
        if (state.secondsRemaining === null) return {};
        if (state.secondsRemaining <= 0) {
          return { items: [], secondsRemaining: null, promoCode: null, discount: 0, promoStatus: 'idle' };
        }
        return { secondsRemaining: state.secondsRemaining - 1 };
      }),

      getCartTotal: () =>
        get().items.reduce((total, item) => total + (item.product?.price || 0) * item.quantity, 0),
      getCartCount: () => get().items.reduce((count, item) => count + item.quantity, 0),
    }),
    {
      name: 'cart-next-storage',
      partialize: (state) => ({ 
        items: state.items, 
        promoCode: state.promoCode, 
        discount: state.discount, 
        secondsRemaining: state.secondsRemaining 
      }),
    }
  )
);

/** Whether the cart drawer is open. UI-only, so kept out of the persisted cart store. */
export const useCartDrawer = create<{ isOpen: boolean; setOpen: (isOpen: boolean) => void }>((set) => ({
  isOpen: false,
  setOpen: (isOpen) => set({ isOpen }),
}));
