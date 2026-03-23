import { createContext, useContext, useReducer, ReactNode, useEffect } from "react";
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
}

type CartAction =
  | { type: "ADD_ITEM"; payload: Product }
  | { type: "REMOVE_ITEM"; payload: string }
  | { type: "CLEAR_CART" }
  | { type: "SET_PROMO_STATUS"; payload: PromoStatus }
  | { type: "SET_PROMO_SUCCESS"; payload: { code: string; discount: number } }
  | { type: "RESET_PROMO" }
  | { type: "START_TIMER" }
  | { type: "TICK_TIMER" }
  | { type: "RESET_TIMER" }
  | { type: "LOAD_STORED_STATE"; payload: CartState };

const initialState: CartState = {
  items: [],
  total: 0,
  promoCode: null,
  discount: 0,
  promoStatus: 'idle',
  secondsRemaining: null,
};

const INITIAL_TIMER = 300; // 5 minutes

function cartReducer(state: CartState, action: CartAction): CartState {
  switch (action.type) {
    case "ADD_ITEM": {
      const existingItemIndex = state.items.findIndex(
        (item) => item.product.id === action.payload.id
      );

      let newItems;
      if (existingItemIndex > -1) {
        newItems = state.items.map((item, index) =>
          index === existingItemIndex
            ? { ...item, quantity: item.quantity + 1 }
            : item
        );
      } else {
        newItems = [...state.items, { product: action.payload, quantity: 1 }];
      }

      const shouldStartTimer = state.items.length > 0 && state.secondsRemaining === null;

      return {
        ...state,
        items: newItems,
        total: newItems.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
        secondsRemaining: shouldStartTimer ? INITIAL_TIMER : state.secondsRemaining,
      };
    }
    case "REMOVE_ITEM": {
      const newItems = state.items.filter((item) => item.product.id !== action.payload);
      return {
        ...state,
        items: newItems,
        total: newItems.reduce((sum, item) => sum + item.product.price * item.quantity, 0),
      };
    }
    case "CLEAR_CART":
      return initialState;
    case "SET_PROMO_STATUS":
      return { ...state, promoStatus: action.payload };
    case "SET_PROMO_SUCCESS":
      return { 
        ...state, 
        promoStatus: 'valid', 
        promoCode: action.payload.code, 
        discount: action.payload.discount 
      };
    case "RESET_PROMO":
      return { ...state, promoStatus: 'idle', promoCode: null, discount: 0 };
    case "START_TIMER":
      return { ...state, secondsRemaining: INITIAL_TIMER };
    case "TICK_TIMER":
      if (state.secondsRemaining === null) return state;
      if (state.secondsRemaining <= 0) {
         return initialState; // Expired!
      }
      return { ...state, secondsRemaining: state.secondsRemaining - 1 };
    case "RESET_TIMER":
      return { ...state, secondsRemaining: null };
    case "LOAD_STORED_STATE":
      return action.payload;
    default:
      return state;
  }
}

interface CartContextType extends CartState {
  addItem: (product: Product) => void;
  removeItem: (productId: string) => void;
  clearCart: () => void;
  applyPromo: (code: string) => Promise<void>;
  resetPromo: () => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

export function CartProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(cartReducer, initialState);

  // Load from LocalStorage
  useEffect(() => {
    const stored = localStorage.getItem('cart-context');
    if (stored) {
      try {
        const parsed = JSON.parse(stored);
        dispatch({ type: "LOAD_STORED_STATE", payload: parsed });
      } catch (e) {
        console.error("Failed to parse cart context", e);
      }
    }
  }, []);

  // Save to LocalStorage
  useEffect(() => {
    if (state !== initialState) {
       localStorage.setItem('cart-context', JSON.stringify(state));
    }
  }, [state]);

  // Timer Tick
  useEffect(() => {
    if (state.secondsRemaining !== null) {
      const interval = setInterval(() => {
        dispatch({ type: "TICK_TIMER" });
      }, 1000);
      return () => clearInterval(interval);
    }
  }, [state.secondsRemaining]);

  const addItem = (product: Product) => dispatch({ type: "ADD_ITEM", payload: product });
  const removeItem = (productId: string) => dispatch({ type: "REMOVE_ITEM", payload: productId });
  const clearCart = () => dispatch({ type: "CLEAR_CART" });

  const applyPromo = async (code: string) => {
    dispatch({ type: "SET_PROMO_STATUS", payload: 'validating' });
    
    await new Promise(resolve => setTimeout(resolve, 1000));

    if (code.toUpperCase() === 'SAVE10') {
        dispatch({ 
          type: "SET_PROMO_SUCCESS", 
          payload: { code: 'SAVE10', discount: state.total * 0.1 } 
        });
    } else if (code.toUpperCase() === 'MINUS20') {
        dispatch({ 
          type: "SET_PROMO_SUCCESS", 
          payload: { code: 'MINUS20', discount: 20 } 
        });
    } else {
        dispatch({ type: "SET_PROMO_STATUS", payload: 'invalid' });
    }
  };

  const resetPromo = () => dispatch({ type: "RESET_PROMO" });

  return (
    <CartContext.Provider value={{ ...state, addItem, removeItem, clearCart, applyPromo, resetPromo }}>
      {children}
    </CartContext.Provider>
  );
}

export function useCartContext() {
  const context = useContext(CartContext);
  if (context === undefined) {
    throw new Error("useCartContext must be used within a CartProvider");
  }
  return context;
}
