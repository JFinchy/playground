// Needs the model's tokenizer, so it is downloaded on first run. Run with `pnpm test:model`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { AutoTokenizer, env } from "@huggingface/transformers";
import { indexText } from "../../src/chunk.js";
import { liveCatalogue, modelCacheDir, root } from "../../src/config.js";
import { loadCorpus } from "../../src/corpus.js";
import { MAX_TOKENS, MODEL, MODEL_REVISION } from "../../src/embed.js";

test("no passage is longer than the embedding model reads", async () => {
  env.cacheDir = modelCacheDir;
  const tokenizer = await AutoTokenizer.from_pretrained(MODEL, { revision: MODEL_REVISION });
  const { chunks } = loadCorpus({ root, products: liveCatalogue() });
  const tooLong = chunks
    .map((c) => ({ id: c.sourceId, tokens: tokenizer.encode(indexText(c)).length }))
    .filter((c) => c.tokens > MAX_TOKENS);
  assert.deepEqual(tooLong, []);
});
