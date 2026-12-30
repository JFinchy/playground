/** Valtio: a proxy mutated in place; snapshots re-render on the properties read. */
import { proxy, subscribe, useSnapshot } from "valtio";
import {
  PROMO_DELAY_MS, RESERVATION_SECONDS, settlePromo, countOf, delay, emptyCart, noPromo, subtotalOf,
  without, type CartState, type Line, type Promo,
} from "../model";
import { createTicker, loadCart, saveCart } from "../storage";
import type { CartActions, CartStrategy } from "../types";

const KEY = "cart-valtio";
const state = proxy<CartState>(loadCart(KEY));

const syncTicker = createTicker(
  () => state.secondsRemaining !== null,
  () => {
    if (state.secondsRemaining === null) return;
    if (state.secondsRemaining > 0) state.secondsRemaining -= 1;
    else Object.assign(state, emptyCart());
  },
);
subscribe(state, () => {
  saveCart(KEY, state);
  syncTicker();
});
syncTicker();

const actions: CartActions = {
  add: (product) => {
    const line = state.items.find((l) => l.product.id === product.id);
    if (line) line.quantity += 1;
    else state.items.push({ product, quantity: 1 });
    state.secondsRemaining ??= RESERVATION_SECONDS;
  },
  remove: (productId) => {
    state.items = without(state.items, productId);
  },
  applyPromo: async (code) => {
    state.promo.status = "validating";
    await delay(PROMO_DELAY_MS);
    state.promo = settlePromo(state.promo, code, subtotalOf(state.items));
  },
  resetPromo: () => {
    state.promo = noPromo();
  },
};

export default {
  useCount: () => countOf(useSnapshot(state).items as readonly Line[]),
  useItems: () => useSnapshot(state).items as readonly Line[],
  useSubtotal: () => subtotalOf(useSnapshot(state).items as readonly Line[]),
  usePromo: () => useSnapshot(state).promo as Promo,
  useSecondsRemaining: () => useSnapshot(state).secondsRemaining,
  useActions: () => actions,
} satisfies CartStrategy;
