/** No library: a module-level store read with `useSyncExternalStore`. */
import { useSyncExternalStore } from "react";
import {
  PROMO_DELAY_MS, RESERVATION_SECONDS, settlePromo, countOf, delay, noPromo, subtotalOf, ticked,
  withAdded, without, type CartState,
} from "../model";
import { createTicker, loadCart, saveCart } from "../storage";
import type { CartActions, CartStrategy } from "../types";

const KEY = "cart-external";
let state = loadCart(KEY);
const listeners = new Set<() => void>();

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

function set(next: CartState) {
  state = next;
  saveCart(KEY, state);
  syncTicker();
  listeners.forEach((listener) => listener());
}

const syncTicker = createTicker(
  () => state.secondsRemaining !== null,
  () => set(ticked(state)),
);
syncTicker();

/** `select` must return a primitive or a reference held in state. */
const useSelect = <T>(select: (s: CartState) => T) => useSyncExternalStore(subscribe, () => select(state));

const actions: CartActions = {
  add: (product) =>
    set({
      ...state,
      items: withAdded(state.items, product),
      secondsRemaining: state.secondsRemaining ?? RESERVATION_SECONDS,
    }),
  remove: (productId) => set({ ...state, items: without(state.items, productId) }),
  applyPromo: async (code) => {
    set({ ...state, promo: { ...state.promo, status: "validating" } });
    await delay(PROMO_DELAY_MS);
    set({ ...state, promo: settlePromo(state.promo, code, subtotalOf(state.items)) });
  },
  resetPromo: () => set({ ...state, promo: noPromo() }),
};

export default {
  useCount: () => useSelect((s) => countOf(s.items)),
  useItems: () => useSelect((s) => s.items),
  useSubtotal: () => useSelect((s) => subtotalOf(s.items)),
  usePromo: () => useSelect((s) => s.promo),
  useSecondsRemaining: () => useSelect((s) => s.secondsRemaining),
  useActions: () => actions,
} satisfies CartStrategy;
