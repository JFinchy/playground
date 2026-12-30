/**
 * mcp-rag as its index.ts starts it, over this repository's real documentation, with
 * two substitutions: a hashed bag of words for the embedding model (no 35 MB
 * download, same results every run) and a made-up catalogue instead of dev.db.
 */
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApp } from "../../mcp-rag/src/app.js";
import { findRepoRoot } from "../../mcp-rag/src/corpus.js";
import type { Embedder } from "../../mcp-rag/src/embed.js";
import { buildRag } from "../../mcp-rag/src/rag.js";
import { PRODUCTS } from "./catalogue.js";

function embed(text: string): Float32Array {
  const vector = new Float32Array(64);
  for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
    let hash = 0;
    for (const char of word) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
    vector[hash % vector.length]! += 1;
  }
  const norm = Math.hypot(...vector) || 1;
  return vector.map((value) => value / norm);
}

const embedder: Embedder = {
  id: "gate-checks-bag-of-words",
  embedDocuments: async (texts) => texts.map(embed),
  embedQuery: async (query) => embed(query),
};

const rag = await buildRag({
  root: findRepoRoot(),
  products: PRODUCTS,
  embedder,
  indexPath: join(mkdtempSync(join(tmpdir(), "gate-checks-rag-")), "index.db"),
});
const port = Number(process.env.PORT);
createApp(rag).listen(port, "127.0.0.1", (error?: Error) => {
  if (error) throw error;
  console.log(`rag ready on ${port}`);
});
