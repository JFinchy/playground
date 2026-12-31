import assert from "node:assert/strict";
import { test } from "node:test";
import { evaluate, failures, missingSources } from "../src/evaluate.js";
import type { Searcher } from "../src/search.js";

const searcher: Searcher = {
  async search(query, { mode }) {
    const ids = mode === "keyword" ? ["x", "a"] : query === "one" ? ["a", "x"] : ["x", "y"];
    return ids.map((sourceId) => ({ sourceId }) as Awaited<ReturnType<Searcher["search"]>>[number]);
  },
};

const questions = [
  { id: "q1", query: "one", relevantIds: ["a"] },
  { id: "q2", query: "two", relevantIds: ["b"] },
];

test("both methods are scored over the same questions", async () => {
  const report = await evaluate(searcher, questions, 5);
  assert.equal(report.semantic.metrics.recallAtK, 0.5);
  assert.equal(report.semantic.metrics.mrr, 0.5);
  assert.equal(report.keyword.metrics.recallAtK, 0.5);
  assert.equal(report.keyword.metrics.mrr, 0.25);
  assert.deepEqual(report.cases.semantic[0], {
    id: "q1",
    query: "one",
    relevantIds: ["a"],
    retrievedIds: ["a", "x"],
  });
});

test("metrics below a threshold are failures, and meeting it exactly passes", async () => {
  const { semantic } = await evaluate(searcher, questions, 5);
  assert.deepEqual(failures(semantic, { recallAtK: 0.5, mrr: 0.5 }), []);
  assert.equal(failures(semantic, { recallAtK: 0.6, mrr: 0.5 }).length, 1);
  assert.equal(failures(semantic, { recallAtK: 0.6, mrr: 0.6 }).length, 2);
});

test("expected sources absent from the corpus are reported by name", () => {
  assert.deepEqual(missingSources(questions, [{ sourceId: "a" }]), ["q2: b"]);
});
