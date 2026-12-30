import assert from "node:assert/strict";
import { test } from "node:test";
import { computeRetrievalMetrics, summarizeRetrievalSuite } from "../src/metrics.js";

const c = (retrievedIds: string[], relevantIds: string[]) => ({ id: "c", query: "q", retrievedIds, relevantIds });

test("recall, precision, hit rate and MRR at k", () => {
  const m = computeRetrievalMetrics(c(["x", "a", "y", "b"], ["a", "b"]), 3);
  assert.equal(m.recallAtK, 0.5);
  assert.equal(m.precisionAtK, 1 / 3);
  assert.equal(m.hitRateAtK, 1);
  assert.equal(m.mrr, 0.5);
  // One hit at rank 2 against an ideal of hits at ranks 1 and 2.
  assert.ok(Math.abs(m.ndcgAtK - 1 / Math.log2(3) / (1 + 1 / Math.log2(3))) < 1e-9);
});

test("duplicate retrieved ids count once, and MRR looks past k, as @gate/rag does", () => {
  const m = computeRetrievalMetrics(c(["x", "x", "y", "a"], ["a"]), 2);
  assert.equal(m.recallAtK, 0);
  assert.equal(m.mrr, 1 / 3);
});

test("cases with nothing relevant are counted and left out of the means", () => {
  const s = summarizeRetrievalSuite([c(["a"], ["a"]), c(["a"], [])], 5);
  assert.equal(s.caseCount, 2);
  assert.equal(s.scoredCaseCount, 1);
  assert.equal(s.noRelevantDocsCount, 1);
  assert.equal(s.metrics.recallAtK, 1);
  assert.equal(s.metrics.k, 5);
});

test("a bad k or an empty suite is an error", () => {
  assert.throws(() => computeRetrievalMetrics(c([], ["a"]), 0));
  assert.throws(() => summarizeRetrievalSuite([], 5));
});
