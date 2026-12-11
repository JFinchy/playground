import type { Product } from "./index";

/** The largest page the scaling scenario can request, matching the bench's upper bound. */
export const MAX_SCALED_PRODUCTS = 5_000;

/**
 * Parse a catalogue size shared by rendering and telemetry. Strings use an explicit
 * ASCII decimal grammar (`digits` with an optional `.fraction`), matching Leptos and
 * Phoenix: whitespace, signs, hex and exponent notation mean the ordinary catalogue.
 * Fractions round down and arbitrarily large valid values cap at 5,000.
 */
export function scaledProductCount(count: string | number | null | undefined): number | undefined {
  if (typeof count === "number") {
    return Number.isFinite(count) && count >= 0
      ? Math.min(Math.floor(count), MAX_SCALED_PRODUCTS)
      : undefined;
  }
  if (typeof count !== "string" || !/^\d+(?:\.\d+)?$/.test(count)) return undefined;
  const whole = Number(count.split(".", 1)[0]);
  return Number.isFinite(whole) ? Math.min(whole, MAX_SCALED_PRODUCTS) : MAX_SCALED_PRODUCTS;
}

/**
 * Repeat the catalogue to the requested number of cards without changing product
 * IDs (links and cart lines still refer to real API products). Each card gets its
 * own object so reference-keyed renderers can distinguish repeated entries.
 */
export function scaleProducts(products: Product[], count: string | number | null | undefined): Product[] {
  if (products.length === 0) return products;
  const target = scaledProductCount(count);
  if (target === undefined) return products;
  return Array.from({ length: target }, (_, index) => ({ ...products[index % products.length] }));
}
