/** Redux Toolkit: one slice, a thunk for the promo check, `useSelector` per value. */
import { configureStore, createSlice, type PayloadAction } from "@reduxjs/toolkit";
import type { ReactNode } from "react";
import { Provider as ReduxProvider, useSelector } from "react-redux";
import type { Product } from "@techstore/types";
import {
  PROMO_DELAY_MS, RESERVATION_SECONDS, settlePromo, countOf, delay, noPromo, subtotalOf, ticked,
  withAdded, without, type CartState,
} from "../model";
import { createTicker, loadCart, saveCart } from "../storage";
import type { CartActions, CartStrategy } from "../types";

const KEY = "cart-redux";

const slice = createSlice({
  name: "cart",
  initialState: () => loadCart(KEY),
  reducers: {
    added(state, { payload }: PayloadAction<Product>) {
      state.items = withAdded(state.items, payload);
      state.secondsRemaining ??= RESERVATION_SECONDS;
    },
    removed(state, { payload }: PayloadAction<string>) {
      state.items = without(state.items, payload);
    },
    tick: (state) => ticked(state),
    promoValidating(state) {
      state.promo.status = "validating";
    },
    promoChecked(state, { payload }: PayloadAction<string>) {
      state.promo = settlePromo(state.promo, payload, subtotalOf(state.items));
    },
    promoReset(state) {
      state.promo = noPromo();
    },
  },
});

const store = configureStore({ reducer: slice.reducer });
const { added, removed, tick, promoValidating, promoChecked, promoReset } = slice.actions;

const syncTicker = createTicker(
  () => store.getState().secondsRemaining !== null,
  () => store.dispatch(tick()),
);
store.subscribe(() => {
  saveCart(KEY, store.getState());
  syncTicker();
});
syncTicker();

const useCart = <T,>(select: (state: CartState) => T) => useSelector(select);

const actions: CartActions = {
  add: (product) => store.dispatch(added(product)),
  remove: (productId) => store.dispatch(removed(productId)),
  applyPromo: async (code) => {
    store.dispatch(promoValidating());
    await delay(PROMO_DELAY_MS);
    store.dispatch(promoChecked(code));
  },
  resetPromo: () => store.dispatch(promoReset()),
};

export default {
  Provider: ({ children }: { children: ReactNode }) => <ReduxProvider store={store}>{children}</ReduxProvider>,
  useCount: () => useCart((s) => countOf(s.items)),
  useItems: () => useCart((s) => s.items),
  useSubtotal: () => useCart((s) => subtotalOf(s.items)),
  usePromo: () => useCart((s) => s.promo),
  useSecondsRemaining: () => useCart((s) => s.secondsRemaining),
  useActions: () => actions,
} satisfies CartStrategy;
