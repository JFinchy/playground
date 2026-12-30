import { createStore } from "solid-js/store";
import { createEffect } from "solid-js";
import { Product, CartItem } from "@techstore/types";

export type PromoStatus = 'idle' | 'validating' | 'valid' | 'invalid';

interface CartState {
  items: CartItem[];
  promoCode: string | null;
  discount: number;
  promoStatus: PromoStatus;
  secondsRemaining: number | null;
}

const INITIAL_TIMER = 300; // 5 minutes

// Initialize from LocalStorage (Client-side only check)
const getInitialState = (): CartState => {
  if (typeof localStorage !== 'undefined') {
    const stored = localStorage.getItem('cart-solid');
    if (stored) {
      const saved: CartState = JSON.parse(stored);
      // A check that was running when the page closed never comes back.
      return saved.promoStatus === 'validating' ? { ...saved, promoStatus: 'idle' } : saved;
    }
  }
  return {
    items: [],
    promoCode: null,
    discount: 0,
    promoStatus: 'idle',
    secondsRemaining: null,
  };
};

const [state, setState] = createStore<CartState>(getInitialState());

// Persistence Effect
createEffect(() => {
  if (typeof localStorage !== 'undefined') {
    // Stringifying the store itself reads every field, so any change runs this again.
    localStorage.setItem('cart-solid', JSON.stringify(state));
  }
});

// Timer Logic
let timerInterval: any;

function startTimer() {
  setState("secondsRemaining", INITIAL_TIMER);
  runTimer();
}

function runTimer() {
  if (timerInterval) clearInterval(timerInterval);
  timerInterval = setInterval(() => {
    // In Solid Store, reading state inside an interval (non-reactive root) is fine
    // because we just want the value, we don't need to track it here.
    const current = state.secondsRemaining;
    if (current !== null && current > 0) {
      setState("secondsRemaining", current - 1);
    } else {
      clearCart(); // Auto-clear on expiry
    }
  }, 1000);
}

// A reload mid-countdown carries on counting.
if (state.secondsRemaining !== null) runTimer();

export const cartStore = state;

export function addToCart(product: Product) {
  // Start timer on first add if not running
  // We can read state directly here (it's a proxy, so we get current value)
  if (state.items.length === 0 && state.secondsRemaining === null) {
    startTimer();
  }

  setState("items", (items) => {
    const existing = items.find((item) => item.productId === product.id);
    if (existing) {
      return items.map((item) =>
        item.productId === product.id
          ? { ...item, quantity: item.quantity + 1 }
          : item
      );
    }
    return [...items, { id: crypto.randomUUID(), productId: product.id, quantity: 1, product }];
  });
}

export function removeFromCart(productId: string) {
    setState("items", (items) => items.filter((i) => i.productId !== productId));
}

export function clearCart() {
    setState({
        items: [],
        promoCode: null,
        discount: 0,
        promoStatus: 'idle',
        secondsRemaining: null
    });
    if (timerInterval) {
        clearInterval(timerInterval);
        timerInterval = undefined;
    }
}

export async function applyPromo(code: string) {
    setState("promoStatus", 'validating');
    
    // Simulate API call
    await new Promise(resolve => setTimeout(resolve, 1000));

    // The reservation may have expired meanwhile, which resets the promo.
    if (state.promoStatus !== 'validating') return;
    const total = getCartTotal();
    const entered = code.trim().toUpperCase();

    if (entered === 'SAVE10') {
        setState({
            promoCode: 'SAVE10',
            discount: total * 0.1,
            promoStatus: 'valid'
        });
    } else if (entered === 'MINUS20') {
        setState({
            promoCode: 'MINUS20',
            discount: Math.min(20, total),
            promoStatus: 'valid'
        });
    } else {
        setState({
            promoCode: null,
            discount: 0,
            promoStatus: 'invalid'
        });
    }
}

export function resetPromo() {
    setState({ promoCode: null, discount: 0, promoStatus: 'idle' });
}

export function getCartTotal() {
    return state.items.reduce((total, item) => total + (item.product?.price || 0) * item.quantity, 0);
}

export function getCartCount() {
    return state.items.reduce((count, item) => count + item.quantity, 0);
}
