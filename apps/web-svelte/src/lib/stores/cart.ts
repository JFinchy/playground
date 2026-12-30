import { writable, derived, get } from 'svelte/store';
import { browser } from '$app/environment';
import type { Product, CartItem } from '@techstore/types';

export type PromoStatus = 'idle' | 'validating' | 'valid' | 'invalid';

interface CartState {
    items: CartItem[];
    promoCode: string | null;
    discount: number;
    promoStatus: PromoStatus;
    secondsRemaining: number | null;
}

const INITIAL_TIMER = 300; // 5 minutes

const initialCartState: CartState = {
    items: [],
    promoCode: null,
    discount: 0,
    promoStatus: 'idle',
    secondsRemaining: null,
};

const stored = browser ? localStorage.getItem('cart-svelte') : null;
const saved: CartState = stored ? JSON.parse(stored) : initialCartState;
// A check that was running when the page closed never comes back.
const startState: CartState = saved.promoStatus === 'validating' ? { ...saved, promoStatus: 'idle' } : saved;

// Create the writable store
const cart = writable<CartState>(startState);

// Persistence Subscription
if (browser) {
    cart.subscribe((val) => {
        localStorage.setItem('cart-svelte', JSON.stringify(val));
    });
}

function createCartStore() {
    const { subscribe, set, update } = cart;
    let timerInterval: any;

    const startTimer = () => {
        update(s => ({ ...s, secondsRemaining: INITIAL_TIMER }));
        runTimer();
    };

    const runTimer = () => {
        if (timerInterval) clearInterval(timerInterval);
        timerInterval = setInterval(() => {
            update((state) => {
                if (state.secondsRemaining === null) return state;
                if (state.secondsRemaining <= 0) {
                    clearInterval(timerInterval);
                    return { ...initialCartState }; // Expired!
                }
                return { ...state, secondsRemaining: state.secondsRemaining - 1 };
            });
        }, 1000);
    };

    // A reload mid-countdown carries on counting.
    if (browser && get(cart).secondsRemaining !== null) runTimer();

    return {
        subscribe,
        addToCart: (product: Product) => {
            update((state) => {
                // Start timer on first add if not running
                if (state.items.length === 0 && state.secondsRemaining === null) {
                    startTimer();
                }

                const existingItem = state.items.find((item) => item.productId === product.id);
                if (existingItem) {
                    return {
                        ...state,
                        items: state.items.map((item) =>
                            item.productId === product.id
                                ? { ...item, quantity: item.quantity + 1 }
                                : item
                        ),
                        secondsRemaining: state.secondsRemaining === null ? INITIAL_TIMER : state.secondsRemaining,
                        promoCode: state.promoCode, discount: state.discount, promoStatus: state.promoStatus
                    };
                }
                return {
                    ...state,
                    items: [...state.items, { id: crypto.randomUUID(), productId: product.id, quantity: 1, product }],
                    secondsRemaining: state.secondsRemaining === null ? INITIAL_TIMER : state.secondsRemaining,
                    promoCode: state.promoCode, discount: state.discount, promoStatus: state.promoStatus
                };
            });
        },
        removeFromCart: (productId: string) => {
            update((state) => ({
                ...state,
                items: state.items.filter((item) => item.productId !== productId),
            }));
        },
        clearCart: () => {
            if (timerInterval) clearInterval(timerInterval);
            set(initialCartState);
        },
        applyPromo: async (code: string) => {
            update(s => ({ ...s, promoStatus: 'validating' }));
            
            await new Promise(resolve => setTimeout(resolve, 1000));
            
            update(state => {
                 // The reservation may have expired meanwhile, which resets the promo.
                 if (state.promoStatus !== 'validating') return state;
                 const entered = code.trim().toUpperCase();
                 const total = state.items.reduce((sum, item) => sum + (item.product?.price || 0) * item.quantity, 0);
                 
                 if (entered === 'SAVE10') {
                     return { 
                         ...state, 
                         promoCode: 'SAVE10', 
                         discount: total * 0.1, 
                         promoStatus: 'valid' 
                     };
                 } else if (entered === 'MINUS20') {
                     return { 
                         ...state, 
                         promoCode: 'MINUS20', 
                         discount: Math.min(20, total), 
                         promoStatus: 'valid' 
                     };
                 } else {
                     return { ...state, promoCode: null, discount: 0, promoStatus: 'invalid' };
                 }
            });
        },
        resetPromo: () => {
            update(s => ({ ...s, promoCode: null, discount: 0, promoStatus: 'idle' }));
        }
    };
}

export const cartStore = createCartStore();

export const cartTotal = derived(cartStore, ($cart) => {
    return $cart.items.reduce((total, item) => total + (item.product?.price || 0) * item.quantity, 0);
});

export const cartCount = derived(cartStore, ($cart) => {
    return $cart.items.reduce((count, item) => count + item.quantity, 0);
});

export const cartDiscount = derived(cartStore, ($cart) => $cart.discount);
export const cartPromoCode = derived(cartStore, ($cart) => $cart.promoCode);
export const cartPromoStatus = derived(cartStore, ($cart) => $cart.promoStatus);
export const secondsRemaining = derived(cartStore, ($cart) => $cart.secondsRemaining);