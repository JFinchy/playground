// Needs the model (about 35 MB, downloaded on first run). Run with `pnpm test:model`.
import assert from "node:assert/strict";
import { test } from "node:test";
import { modelCacheDir } from "../../src/config.js";
import { transformersEmbedder } from "../../src/embed.js";

const embedder = transformersEmbedder(modelCacheDir);
const sentence = "The checkout timer counts down from five minutes.";

test("a passage's vector does not depend on what it was embedded alongside", async () => {
  // int8 ONNX models scale activations per batch, and the cache holds vectors from any batch.
  const [alone] = await embedder.embedDocuments([sentence]);
  const [, accompanied] = await embedder.embedDocuments(["word ".repeat(300), sentence]);
  assert.deepEqual(accompanied, alone);
});

test("a paraphrase scores above an unrelated sentence", async () => {
  const [near, far] = await embedder.embedDocuments([sentence, "Tailwind compiles CSS at build time."]);
  const query = await embedder.embedQuery("How long before the cart expires?");
  const dot = (v: Float32Array) => v.reduce((sum, x, i) => sum + x * query[i], 0);
  assert.ok(dot(near) > dot(far));
});
