export interface Tick {
  sequence: number;
  symbol: string;
  price: number;
  change: number;
}

/** mulberry32: a small seedable PRNG returning numbers in [0, 1). */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cents = (value: number) => Math.round(value * 100) / 100;

/**
 * Simulated prices: a random walk of at most ±1% per step, each symbol starting
 * between 50 and 500. The output depends only on the seed and the symbol list.
 */
export function createTickGenerator(seed: number, symbols: readonly string[]): () => Tick {
  const next = random(seed);
  const prices = symbols.map(() => cents(50 + next() * 450));
  let sequence = 0;

  return () => {
    const index = sequence % symbols.length;
    const previous = prices[index];
    const price = Math.max(0.01, cents(previous * (1 + (next() - 0.5) * 0.02)));
    prices[index] = price;
    sequence++;
    return { sequence, symbol: symbols[index], price, change: cents(price - previous) };
  };
}
