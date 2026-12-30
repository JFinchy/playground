import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Product } from "../src/corpus.js";
import type { Question } from "../src/evaluate.js";

export const questions = JSON.parse(readFileSync(join(import.meta.dirname, "questions.json"), "utf8")) as Question[];

// This app's README discusses the eval, so indexing it would leak answers into the corpus.
export const exclude = ["apps/mcp-rag/README.md"];

/**
 * A fixed stand-in for packages/db/prisma/seed.ts: same names and descriptions, but prices
 * and stock that do not change. The seed draws those at random and the database is not in
 * git, so scoring against it would differ from one machine to the next.
 */
export const products: Product[] = Array.from({ length: 50 }, (_, i) => ({
  id: `eval-${i + 1}`,
  name: `Tech Gadget ${i + 1}`,
  description: `This is a high-quality tech gadget number ${i + 1}. perfect for your needs.`,
  price: ((i * 379) % 1000) + 10,
  stock: (i * 37) % 100,
}));
