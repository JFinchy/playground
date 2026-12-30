/**
 * A made-up catalogue for the stub backend and for mcp-rag's index. The ids mix
 * letters and digits in every group, as random UUIDs do: gate's scanner reads an
 * all-digit one as a card number (pinned in test/gate.test.ts).
 */
export const PRODUCTS = Array.from({ length: 12 }, (_, i) => ({
  id: `3f9c2a7e-5b1d-4c8a-a6f0-9d2e7b4c1a${(i + 16).toString(16)}`,
  name: `Tech Gadget ${i + 1}`,
  description: `A gadget for checking servers, number ${i + 1} of twelve.`,
  price: 10 + i,
  image: `https://picsum.photos/seed/${i + 1}/200`,
  stock: 5 + i,
}));
