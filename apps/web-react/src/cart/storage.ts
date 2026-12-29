import { emptyCart, type CartState } from "./model";

export function loadCart(key: string): CartState {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return emptyCart();
    const saved = JSON.parse(raw) as CartState;
    // A reload cancels any check in flight.
    if (saved.promo.status === "validating") saved.promo.status = "idle";
    return { ...emptyCart(), ...saved };
  } catch {
    return emptyCart();
  }
}

export function saveCart(key: string, { items, promo, secondsRemaining }: CartState) {
  localStorage.setItem(key, JSON.stringify({ items, promo, secondsRemaining }));
}

/**
 * A one-second interval that runs only while a reservation does. `sync` is safe
 * to call after every change; it starts or stops the interval as needed.
 */
export function createTicker(isRunning: () => boolean, tick: () => void) {
  let interval: ReturnType<typeof setInterval> | undefined;
  return function sync() {
    if (isRunning()) interval ??= setInterval(tick, 1000);
    else if (interval !== undefined) {
      clearInterval(interval);
      interval = undefined;
    }
  };
}
