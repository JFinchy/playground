/**
 * The cart as a plain object plus a list of listeners. Each change says what
 * changed ("items", "timer" or "promo"), so the views patch only the nodes that
 * depend on it: the bare minimum of DOM work the framework apps are measured
 * against. Same rules as the other apps: a 5-minute timer starts on the first
 * add and empties the cart when it runs out; SAVE10 and MINUS20 are valid
 * codes, checked after a fake 1 s round trip.
 */
import type { Product } from "@techstore/types";

export type PromoStatus = "idle" | "validating" | "valid" | "invalid";
export type Change = "items" | "timer" | "promo";

export interface Line {
  product: Product;
  quantity: number;
}

export interface CartState {
  items: Line[];
  promoCode: string | null;
  discount: number;
  promoStatus: PromoStatus;
  secondsRemaining: number | null;
}

const STORAGE_KEY = "cart-vanilla";
const INITIAL_TIMER = 300;

const empty = (): CartState => ({
  items: [],
  promoCode: null,
  discount: 0,
  promoStatus: "idle",
  secondsRemaining: null,
});

function load(): CartState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? { ...empty(), ...JSON.parse(raw), promoStatus: "idle" } : empty();
  } catch {
    return empty();
  }
}

export const cart: CartState = load();
const listeners = new Set<(change: Change) => void>();
let ticker: ReturnType<typeof setInterval> | undefined;

export function subscribe(fn: (change: Change) => void) {
  listeners.add(fn);
}

function emit(change: Change) {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(cart));
  listeners.forEach((fn) => fn(change));
}

function startTicker() {
  if (ticker) return;
  ticker = setInterval(() => {
    if (cart.secondsRemaining === null) return;
    if (cart.secondsRemaining <= 0) {
      clearInterval(ticker);
      ticker = undefined;
      Object.assign(cart, empty());
      emit("items");
      emit("promo");
    } else {
      cart.secondsRemaining -= 1;
    }
    emit("timer");
  }, 1000);
}

// A reload mid-countdown carries on counting.
if (cart.secondsRemaining !== null) startTicker();

export const count = () => cart.items.reduce((n, l) => n + l.quantity, 0);
export const subtotal = () => cart.items.reduce((sum, l) => sum + l.product.price * l.quantity, 0);

export function add(product: Product) {
  const line = cart.items.find((l) => l.product.id === product.id);
  if (line) line.quantity += 1;
  else cart.items.push({ product, quantity: 1 });
  if (cart.secondsRemaining === null) {
    cart.secondsRemaining = INITIAL_TIMER;
    startTicker();
    emit("timer");
  }
  emit("items");
}

export function remove(productId: string) {
  cart.items = cart.items.filter((l) => l.product.id !== productId);
  emit("items");
}

export async function applyPromo(code: string) {
  cart.promoStatus = "validating";
  emit("promo");
  await new Promise((r) => setTimeout(r, 1000));
  // The reservation may have expired meanwhile, which resets the promo.
  if ((cart.promoStatus as PromoStatus) !== "validating") return;
  const upper = code.trim().toUpperCase();
  if (upper === "SAVE10") Object.assign(cart, { promoCode: upper, discount: subtotal() * 0.1, promoStatus: "valid" });
  else if (upper === "MINUS20") Object.assign(cart, { promoCode: upper, discount: Math.min(20, subtotal()), promoStatus: "valid" });
  else Object.assign(cart, { promoCode: null, discount: 0, promoStatus: "invalid" });
  emit("promo");
}

export function resetPromo() {
  Object.assign(cart, { promoCode: null, discount: 0, promoStatus: "idle" });
  emit("promo");
}
