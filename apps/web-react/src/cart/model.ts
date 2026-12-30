/**
 * The cart's rules, with no library in sight. Every strategy in ./strategies
 * follows these, so a difference between two of them is the store, not the cart.
 * Same rules as apps/web-vanilla: a 5-minute timer starts on the first add and
 * empties the cart when it runs out; SAVE10 and MINUS20 are valid codes,
 * checked after a fake 1 s round trip.
 */
import type { Product } from "@techstore/types";

export type PromoStatus = "idle" | "validating" | "valid" | "invalid";

export interface Line {
  product: Product;
  quantity: number;
}

export interface Promo {
  code: string | null;
  discount: number;
  status: PromoStatus;
}

export interface CartState {
  items: Line[];
  promo: Promo;
  secondsRemaining: number | null;
}

export const RESERVATION_SECONDS = 300;
export const PROMO_DELAY_MS = 1000;

export const noPromo = (): Promo => ({ code: null, discount: 0, status: "idle" });
export const emptyCart = (): CartState => ({ items: [], promo: noPromo(), secondsRemaining: null });

export const countOf = (items: readonly Line[]) => items.reduce((n, l) => n + l.quantity, 0);
export const subtotalOf = (items: readonly Line[]) =>
  items.reduce((sum, l) => sum + l.product.price * l.quantity, 0);

export function withAdded(items: readonly Line[], product: Product): Line[] {
  return items.some((l) => l.product.id === product.id)
    ? items.map((l) => (l.product.id === product.id ? { ...l, quantity: l.quantity + 1 } : l))
    : [...items, { product, quantity: 1 }];
}

export const without = (items: readonly Line[], productId: string): Line[] =>
  items.filter((l) => l.product.id !== productId);

export function checkPromo(input: string, subtotal: number): Promo {
  const code = input.trim().toUpperCase();
  if (code === "SAVE10") return { code, discount: subtotal * 0.1, status: "valid" };
  if (code === "MINUS20") return { code, discount: Math.min(20, subtotal), status: "valid" };
  return { code: null, discount: 0, status: "invalid" };
}

/**
 * The promo once a check started earlier comes back. If the cart expired in the
 * meantime the promo was reset, and the late answer must not land on it.
 */
export const settlePromo = (current: Promo, input: string, subtotal: number): Promo =>
  current.status === "validating" ? checkPromo(input, subtotal) : current;

/** The state one second later. */
export function ticked(state: CartState): CartState {
  if (state.secondsRemaining === null) return state;
  if (state.secondsRemaining <= 0) return emptyCart();
  return { ...state, secondsRemaining: state.secondsRemaining - 1 };
}

export const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
