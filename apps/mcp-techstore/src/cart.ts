import { randomUUID } from "node:crypto";
import { Product } from "./adapters.js";

export interface CartItem {
  product: Product;
  quantity: number;
}

export interface Cart {
  id: string;
  items: CartItem[];
  subtotal: number;
  discount: number;
  total: number;
  promoCode: string | null;
  createdAt: string;
  expiresAt: string;
}

export class BasketError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "BasketError";
  }
}

const BASKET_TTL_MS = 30 * 60 * 1000;

// Baskets live only in this process. MCP has no protocol-level session, so the
// handle returned by createBasket is the only thing tying calls together. In
// production this Map would be Redis or a Postgres table so that handles
// survive restarts and work across replicas.
const baskets = new Map<string, Cart>();

const PROMO_CODES = ["SAVE10", "MINUS20"] as const;

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function isExpired(cart: Cart, now: number): boolean {
  return Date.parse(cart.expiresAt) <= now;
}

// Lazy sweep: called on every access instead of a setInterval, which would keep
// an otherwise idle Node process alive.
function sweepExpired(): void {
  const now = Date.now();
  for (const [id, cart] of baskets) {
    if (isExpired(cart, now)) {
      baskets.delete(id);
    }
  }
}

function recompute(cart: Cart): void {
  const subtotal = roundMoney(
    cart.items.reduce((sum, item) => sum + item.product.price * item.quantity, 0)
  );

  let discount = 0;
  if (cart.promoCode === "SAVE10") {
    discount = roundMoney(subtotal * 0.1);
  } else if (cart.promoCode === "MINUS20") {
    discount = Math.min(20, subtotal);
  }

  cart.subtotal = subtotal;
  cart.discount = roundMoney(discount);
  cart.total = roundMoney(Math.max(0, subtotal - cart.discount));
}

function notFound(id: string): BasketError {
  return new BasketError(
    `Basket ${id} not found or expired. Call create_basket to start a new one.`
  );
}

export function createBasket(): Cart {
  sweepExpired();

  const now = Date.now();
  const cart: Cart = {
    // The handle is effectively a bearer token for an unauthenticated server,
    // so it must be unguessable rather than sequential.
    id: `bsk_${randomUUID()}`,
    items: [],
    subtotal: 0,
    discount: 0,
    total: 0,
    promoCode: null,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + BASKET_TTL_MS).toISOString(),
  };

  baskets.set(cart.id, cart);
  return cart;
}

export function getBasket(id: string): Cart {
  sweepExpired();

  const cart = baskets.get(id);
  if (!cart) {
    throw notFound(id);
  }

  return cart;
}

export function addItem(id: string, product: Product, quantity = 1): Cart {
  const cart = getBasket(id);

  if (!Number.isFinite(quantity) || quantity < 1) {
    throw new BasketError(
      `Quantity must be a positive whole number, received ${quantity}.`
    );
  }

  const existing = cart.items.find((item) => item.product.id === product.id);
  if (existing) {
    existing.quantity += Math.trunc(quantity);
    existing.product = product;
  } else {
    cart.items.push({ product, quantity: Math.trunc(quantity) });
  }

  recompute(cart);
  return cart;
}

export function removeItem(id: string, productId: string): Cart {
  const cart = getBasket(id);

  const index = cart.items.findIndex((item) => item.product.id === productId);
  if (index === -1) {
    throw new BasketError(
      `Product ${productId} is not in basket ${id}. Call get_basket to see its current contents.`
    );
  }

  cart.items.splice(index, 1);
  recompute(cart);
  return cart;
}

export function clearBasket(id: string): Cart {
  const cart = getBasket(id);

  cart.items = [];
  cart.promoCode = null;
  recompute(cart);
  return cart;
}

export async function applyPromo(id: string, code: string): Promise<Cart> {
  const cart = getBasket(id);

  // Simulated latency: a real deployment would validate the code against a
  // promotions service, so callers should not assume this resolves instantly.
  await new Promise((resolve) => setTimeout(resolve, 300));

  const normalized = code.trim().toUpperCase();
  if (!PROMO_CODES.includes(normalized as (typeof PROMO_CODES)[number])) {
    throw new Error(
      `Promo code "${code}" is not valid. Valid codes are: ${PROMO_CODES.join(", ")}.`
    );
  }

  // Re-read: the basket may have expired during the awaited validation.
  const fresh = getBasket(cart.id);
  fresh.promoCode = normalized;
  recompute(fresh);
  return fresh;
}

export function resetPromo(id: string): Cart {
  const cart = getBasket(id);

  cart.promoCode = null;
  recompute(cart);
  return cart;
}

export function basketCount(): number {
  sweepExpired();
  return baskets.size;
}
