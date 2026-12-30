export interface Embedder {
  /** Identifies model and settings; cached vectors are only reused for the same id. */
  id: string;
  embedDocuments(texts: string[]): Promise<Float32Array[]>;
  embedQuery(query: string): Promise<Float32Array>;
}

/**
 * bge-small-en-v1.5: MIT licensed, 384 dimensions, reads 512 tokens (all-MiniLM-L6-v2
 * stops at 256, about half a chunk here), and is a download of roughly 35 MB quantised.
 * It runs locally on CPU through ONNX, so it costs nothing and sends no text anywhere.
 */
export const MODEL = "Xenova/bge-small-en-v1.5";
export const MODEL_REVISION = "ea104dacec62c0de699686887e3f920caeb4f3e3";
export const MAX_TOKENS = 512;
/** The model card asks for this in front of queries, not passages. */
const QUERY_PREFIX = "Represent this sentence for searching relevant passages: ";

/** Loads the library and the model on first use, so importing this file costs nothing. */
export function transformersEmbedder(cacheDir: string): Embedder {
  const load = async () => {
    const { env, pipeline } = await import("@huggingface/transformers");
    env.cacheDir = cacheDir;
    return pipeline("feature-extraction", MODEL, { revision: MODEL_REVISION, dtype: "q8" });
  };
  let loading: ReturnType<typeof load> | undefined;

  const embed = async (texts: string[]): Promise<Float32Array[]> => {
    const extract = await (loading ??= load());
    const vectors: Float32Array[] = [];
    // One at a time: an int8 model scales activations over the whole batch, so a passage's
    // vector would otherwise depend on its neighbours, and cached runs would score differently
    // from fresh ones. A few hundred passages still index in seconds.
    for (const text of texts) {
      const output = await extract(text, { pooling: "cls", normalize: true });
      vectors.push((output.data as Float32Array).slice());
    }
    return vectors;
  };

  return {
    id: `${MODEL}@${MODEL_REVISION}:q8:cls:unbatched`,
    embedDocuments: embed,
    embedQuery: async (query) => (await embed([QUERY_PREFIX + query]))[0],
  };
}
