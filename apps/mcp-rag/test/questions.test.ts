import assert from "node:assert/strict";
import { test } from "node:test";
import { exclude, products, questions } from "../eval/corpus.js";
import { findRepoRoot, loadCorpus } from "../src/corpus.js";
import { missingSources } from "../src/evaluate.js";

test("every expected source in the question set exists in the repository today", () => {
  const { chunks } = loadCorpus({ root: findRepoRoot(), products, exclude });
  assert.deepEqual(missingSources(questions, chunks), []);
  assert.equal(new Set(questions.map((q) => q.id)).size, questions.length);
});
