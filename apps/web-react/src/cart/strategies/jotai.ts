/** Jotai: one atom per slice, derived atoms for the totals. */
import { atom, getDefaultStore, useAtomValue } from "jotai";
import { atomWithStorage, createJSONStorage } from "jotai/utils";
import type { Product } from "@techstore/types";
import {
  PROMO_DELAY_MS, RESERVATION_SECONDS, settlePromo, countOf, delay, noPromo, subtotalOf, withAdded,
  without, type Line, type Promo,
} from "../model";
import { createTicker } from "../storage";
import type { CartActions, CartStrategy } from "../types";

/**
 * Read storage when the atom is created, not on first mount. Without `subscribe`:
 * no other store follows other tabs, and here each tab would adopt the others'
 * seconds and count them down again.
 */
const persisted = <T>(key: string, initial: T) => {
  const { getItem, setItem, removeItem } = createJSONStorage<T>();
  return atomWithStorage<T>(key, initial, { getItem, setItem, removeItem }, { getOnInit: true });
};

const itemsAtom = persisted<Line[]>("cart-jotai-items", []);
const promoAtom = persisted<Promo>("cart-jotai-promo", noPromo());
const secondsAtom = persisted<number | null>("cart-jotai-seconds", null);

const countAtom = atom((get) => countOf(get(itemsAtom)));
const subtotalAtom = atom((get) => subtotalOf(get(itemsAtom)));

const addAtom = atom(null, (get, set, product: Product) => {
  set(itemsAtom, withAdded(get(itemsAtom), product));
  if (get(secondsAtom) === null) set(secondsAtom, RESERVATION_SECONDS);
});
const tickAtom = atom(null, (get, set) => {
  const seconds = get(secondsAtom);
  if (seconds === null) return;
  if (seconds > 0) return set(secondsAtom, seconds - 1);
  set(itemsAtom, []);
  set(promoAtom, noPromo());
  set(secondsAtom, null);
});
const applyPromoAtom = atom(null, async (get, set, code: string) => {
  set(promoAtom, { ...get(promoAtom), status: "validating" });
  await delay(PROMO_DELAY_MS);
  set(promoAtom, settlePromo(get(promoAtom), code, get(subtotalAtom)));
});

const store = getDefaultStore();
if (store.get(promoAtom).status === "validating") store.set(promoAtom, noPromo());

const syncTicker = createTicker(
  () => store.get(secondsAtom) !== null,
  () => store.set(tickAtom),
);
store.sub(secondsAtom, syncTicker);
syncTicker();

const actions: CartActions = {
  add: (product) => store.set(addAtom, product),
  remove: (productId) => store.set(itemsAtom, without(store.get(itemsAtom), productId)),
  applyPromo: (code) => void store.set(applyPromoAtom, code),
  resetPromo: () => store.set(promoAtom, noPromo()),
};

export default {
  useCount: () => useAtomValue(countAtom),
  useItems: () => useAtomValue(itemsAtom),
  useSubtotal: () => useAtomValue(subtotalAtom),
  usePromo: () => useAtomValue(promoAtom),
  useSecondsRemaining: () => useAtomValue(secondsAtom),
  useActions: () => actions,
} satisfies CartStrategy;
