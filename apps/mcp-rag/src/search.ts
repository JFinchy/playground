import { indexText, type Chunk, type SourceKind } from "./chunk.js";
import type { Embedder } from "./embed.js";

/** `keyword-stopped` exists for the eval only, as a fairer second baseline. */
export type SearchMode = "semantic" | "keyword" | "keyword-stopped";

export interface SearchOptions {
  mode: SearchMode;
  limit: number;
  kind?: SourceKind;
}

export type Passage = Chunk & { score: number };

export interface Searcher {
  search(query: string, options: SearchOptions): Promise<Passage[]>;
}

const tokenize = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

const STOP = new Set(
  (
    "a an and any are as at be been but by can did do does for from get has have how i if in into is it its " +
    "many much my no not of on one or so than that the their them then there this to was way what when where " +
    "which who why with you"
  ).split(" "),
);

/** Drops filler words and a plural "s". Crude, but it is what a first improvement looks like. */
const tokenizeStopped = (text: string): string[] =>
  tokenize(text)
    .filter((t) => !STOP.has(t))
    .map((t) => t.replace(/(?<=\p{L}{3})s$/u, ""));

/** Okapi BM25 with the usual constants. With `tokenize` it is the plain baseline. */
function bm25(texts: string[], split = tokenize): (query: string) => number[] {
  const k1 = 1.2;
  const b = 0.75;
  const docs = texts.map((text) => {
    const counts = new Map<string, number>();
    const tokens = split(text);
    for (const t of tokens) counts.set(t, (counts.get(t) ?? 0) + 1);
    return { counts, length: tokens.length };
  });
  const meanLength = docs.reduce((sum, d) => sum + d.length, 0) / (docs.length || 1);
  const frequency = new Map<string, number>();
  for (const { counts } of docs) {
    for (const term of counts.keys()) frequency.set(term, (frequency.get(term) ?? 0) + 1);
  }

  return (query) => {
    const terms = [...new Set(split(query))];
    return docs.map(({ counts, length }) =>
      terms.reduce((score, term) => {
        const tf = counts.get(term);
        if (!tf) return score;
        const df = frequency.get(term)!;
        const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
        return score + (idf * tf * (k1 + 1)) / (tf + k1 * (1 - b + (b * length) / meanLength));
      }, 0),
    );
  };
}

const dot = (a: Float32Array, b: Float32Array): number => a.reduce((sum, x, i) => sum + x * b[i], 0);

export function createSearcher(chunks: Chunk[], vectors: Float32Array[], embedder: Embedder): Searcher {
  const texts = chunks.map(indexText);
  const keyword = { keyword: bm25(texts), "keyword-stopped": bm25(texts, tokenizeStopped) };

  return {
    async search(query, { mode, limit, kind }) {
      let scores: number[];
      if (mode === "semantic") {
        const q = await embedder.embedQuery(query);
        scores = vectors.map((v) => dot(q, v));
      } else {
        scores = keyword[mode](query);
      }

      const ranked = chunks
        .map((chunk, i) => ({ ...chunk, score: scores[i] }))
        .filter((p) => (!kind || p.kind === kind) && (mode === "semantic" || p.score > 0))
        .sort((a, b) => b.score - a.score);

      // One passage per source: the best one, so a long section cannot fill the results.
      const best = new Map<string, Passage>();
      for (const passage of ranked) {
        if (!best.has(passage.sourceId)) best.set(passage.sourceId, passage);
        if (best.size === limit) break;
      }
      return [...best.values()];
    },
  };
}
