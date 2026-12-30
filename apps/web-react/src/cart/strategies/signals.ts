/**
 * Preact signals in React. `observer` does by hand what the library's Babel
 * transform would generate: track the signals a component reads while rendering.
 */
import { batch, computed, effect, signal } from "@preact/signals-react";
import { useSignals } from "@preact/signals-react/runtime";
import type { FunctionComponent } from "react";
import {
  PROMO_DELAY_MS, RESERVATION_SECONDS, settlePromo, countOf, delay, noPromo, subtotalOf, withAdded,
  without,
} from "../model";
import { createTicker, loadCart, saveCart } from "../storage";
import type { CartActions, CartStrategy } from "../types";

const KEY = "cart-signals";
const saved = loadCart(KEY);

const items = signal(saved.items);
const promo = signal(saved.promo);
const seconds = signal(saved.secondsRemaining);
const count = computed(() => countOf(items.value));
const subtotal = computed(() => subtotalOf(items.value));

const syncTicker = createTicker(
  () => seconds.peek() !== null,
  () => {
    const left = seconds.peek();
    if (left === null) return;
    if (left > 0) seconds.value = left - 1;
    else
      batch(() => {
        items.value = [];
        promo.value = noPromo();
        seconds.value = null;
      });
  },
);
effect(() => {
  saveCart(KEY, { items: items.value, promo: promo.value, secondsRemaining: seconds.value });
  syncTicker();
});

const actions: CartActions = {
  add: (product) =>
    batch(() => {
      items.value = withAdded(items.peek(), product);
      if (seconds.peek() === null) seconds.value = RESERVATION_SECONDS;
    }),
  remove: (productId) => {
    items.value = without(items.peek(), productId);
  },
  applyPromo: async (code) => {
    promo.value = { ...promo.peek(), status: "validating" };
    await delay(PROMO_DELAY_MS);
    promo.value = settlePromo(promo.peek(), code, subtotal.peek());
  },
  resetPromo: () => {
    promo.value = noPromo();
  },
};

function observer<P extends object>(component: FunctionComponent<P>): FunctionComponent<P> {
  return function Tracked(props: P) {
    const tracking = useSignals(1);
    try {
      // Called as a function so its signal reads happen inside this tracking.
      return (component as (props: P) => ReturnType<FunctionComponent<P>>)(props);
    } finally {
      tracking.f();
    }
  };
}

export default {
  observer,
  useCount: () => count.value,
  useItems: () => items.value,
  useSubtotal: () => subtotal.value,
  usePromo: () => promo.value,
  useSecondsRemaining: () => seconds.value,
  useActions: () => actions,
} satisfies CartStrategy;
