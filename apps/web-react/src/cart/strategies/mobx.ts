/** MobX: an observable store mutated in place; readers are wrapped in `observer`. */
import { autorun, makeAutoObservable, runInAction, toJS } from "mobx";
import { observer } from "mobx-react-lite";
import type { FunctionComponent } from "react";
import type { Product } from "@techstore/types";
import {
  PROMO_DELAY_MS, RESERVATION_SECONDS, settlePromo, countOf, delay, emptyCart, noPromo, subtotalOf,
  without,
} from "../model";
import { createTicker, loadCart, saveCart } from "../storage";
import type { CartActions, CartStrategy } from "../types";

const KEY = "cart-mobx";

class CartStore {
  items;
  promo;
  secondsRemaining;

  constructor() {
    const saved = loadCart(KEY);
    this.items = saved.items;
    this.promo = saved.promo;
    this.secondsRemaining = saved.secondsRemaining;
    makeAutoObservable(this, {}, { autoBind: true });
  }

  get count() {
    return countOf(this.items);
  }

  get subtotal() {
    return subtotalOf(this.items);
  }

  add(product: Product) {
    const line = this.items.find((l) => l.product.id === product.id);
    if (line) line.quantity += 1;
    else this.items.push({ product, quantity: 1 });
    this.secondsRemaining ??= RESERVATION_SECONDS;
  }

  remove(productId: string) {
    this.items = without(this.items, productId);
  }

  tick() {
    if (this.secondsRemaining === null) return;
    if (this.secondsRemaining > 0) this.secondsRemaining -= 1;
    else Object.assign(this, emptyCart());
  }

  async applyPromo(code: string) {
    this.promo.status = "validating";
    await delay(PROMO_DELAY_MS);
    runInAction(() => {
      this.promo = settlePromo(this.promo, code, this.subtotal);
    });
  }

  resetPromo() {
    this.promo = noPromo();
  }
}

const store = new CartStore();
const syncTicker = createTicker(() => store.secondsRemaining !== null, store.tick);
autorun(() => {
  saveCart(KEY, {
    items: toJS(store.items),
    promo: toJS(store.promo),
    secondsRemaining: store.secondsRemaining,
  });
  syncTicker();
});

const actions: CartActions = store;

export default {
  observer: <P extends object>(component: FunctionComponent<P>) =>
    observer(component) as unknown as FunctionComponent<P>,
  useCount: () => store.count,
  useItems: () => store.items,
  useSubtotal: () => store.subtotal,
  usePromo: () => store.promo,
  useSecondsRemaining: () => store.secondsRemaining,
  useActions: () => actions,
} satisfies CartStrategy;
