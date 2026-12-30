import { loadCorpus, type Document, type Product } from "./corpus.js";
import type { Embedder } from "./embed.js";
import { createSearcher, type Searcher } from "./search.js";
import { embedWithCache } from "./store.js";

export interface Rag {
  documents: Document[];
  chunks: { sourceId: string }[];
  searcher: Searcher;
  stats: { documents: number; products: number; chunks: number; model: string };
}

export async function buildRag({
  root,
  products,
  embedder,
  indexPath,
  exclude,
  prune,
}: {
  root: string;
  products: Product[];
  embedder: Embedder;
  indexPath: string;
  exclude?: string[];
  prune?: boolean;
}): Promise<Rag> {
  const { documents, chunks } = loadCorpus({ root, products, exclude });
  const vectors = await embedWithCache(indexPath, embedder, chunks, { prune });
  return {
    documents,
    chunks,
    searcher: createSearcher(chunks, vectors, embedder),
    stats: {
      documents: documents.filter((d) => d.kind === "docs").length,
      products: products.length,
      chunks: chunks.length,
      model: embedder.id,
    },
  };
}
