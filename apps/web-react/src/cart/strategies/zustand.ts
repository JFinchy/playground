/** Zustand: one store outside React, each component selects its slice. */
import { create } from "zustand";
import { persist } from "zustand/middleware";
import {
  PROMO_DELAY_MS, RESERVATION_SECONDS, settlePromo, countOf, delay, emptyCart, noPromo, subtotalOf,
  ticked, withAdded, without, type CartState,
} from "../model";
import { createTicker } from "../storage";
import type { CartActions, CartStrategy } from "../types";

const useStore = create<CartState & CartActions>()(
  persist(
    (set) => ({
      ...emptyCart(),
      add: (product) =>
        set((s) => ({
          items: withAdded(s.items, product),
          secondsRemaining: s.secondsRemaining ?? RESERVATION_SECONDS,
        })),
      remove: (productId) => set((s) => ({ items: without(s.items, productId) })),
      applyPromo: async (code) => {
        set((s) => ({ promo: { ...s.promo, status: "validating" } }));
        await delay(PROMO_DELAY_MS);
        set((s) => ({ promo: settlePromo(s.promo, code, subtotalOf(s.items)) }));
      },
      resetPromo: () => set({ promo: noPromo() }),
    }),
    {
      name: "cart-zustand",
      partialize: ({ items, promo, secondsRemaining }) => ({ items, promo, secondsRemaining }),
      merge: (saved, current) => {
        const state = { ...current, ...(saved as CartState) };
        if (state.promo.status === "validating") state.promo = { ...state.promo, status: "idle" };
        return state;
      },
    },
  ),
);

const syncTicker = createTicker(
  () => useStore.getState().secondsRemaining !== null,
  () => useStore.setState((s) => ticked(s)),
);
useStore.subscribe(syncTicker);
syncTicker();

// Actions never change, so selecting the whole state once gives stable functions.
const { add, remove, applyPromo, resetPromo } = useStore.getState();
const actions: CartActions = { add, remove, applyPromo, resetPromo };

export default {
  useCount: () => useStore((s) => countOf(s.items)),
  useItems: () => useStore((s) => s.items),
  useSubtotal: () => useStore((s) => subtotalOf(s.items)),
  usePromo: () => useStore((s) => s.promo),
  useSecondsRemaining: () => useStore((s) => s.secondsRemaining),
  useActions: () => actions,
} satisfies CartStrategy;
