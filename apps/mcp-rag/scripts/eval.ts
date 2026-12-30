/**
 * Scores semantic search against two BM25 baselines on eval/questions.json: plain, and with
 * filler words and plurals stripped ("stopped"). Needs the model.
 * The floors apply to semantic search, the default. Exit 1: below a floor. Exit 2: the
 * question set no longer matches the repository.
 *
 *   pnpm eval [--k 5] [--min-recall 0.5] [--min-mrr 0.4] [--json report.json]
 */
import { writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { exclude, products, questions } from "../eval/corpus.js";
import { indexPath, modelCacheDir, root } from "../src/config.js";
import { transformersEmbedder } from "../src/embed.js";
import { evaluate, failures, missingSources } from "../src/evaluate.js";
import { buildRag } from "../src/rag.js";

// Regression floors, set a little under what was measured when they were written
// (see the README). They say "no worse than then", not "good enough".
const FLOORS = { recallAtK: 0.82, mrr: 0.72 };

const { values } = parseArgs({
  options: {
    k: { type: "string", default: "5" },
    "min-recall": { type: "string", default: String(FLOORS.recallAtK) },
    "min-mrr": { type: "string", default: String(FLOORS.mrr) },
    json: { type: "string" },
  },
});

const k = Number(values.k);
const floors = { recallAtK: Number(values["min-recall"]), mrr: Number(values["min-mrr"]) };
if (Object.values(floors).some((f) => !(f >= 0 && f <= 1))) {
  console.error("--min-recall and --min-mrr must be numbers from 0 to 1");
  process.exit(2);
}

const rag = await buildRag({ root, products, exclude, embedder: transformersEmbedder(modelCacheDir), indexPath });

const missing = missingSources(questions, rag.chunks);
if (missing.length) {
  console.error(`Expected sources missing from the corpus (renamed heading?):\n  ${missing.join("\n  ")}`);
  process.exit(2);
}

const report = await evaluate(rag.searcher, questions, k);
if (values.json) writeFileSync(values.json, JSON.stringify(report, null, 2));

const COLUMNS = [
  { heading: "semantic", mode: "semantic", summary: report.semantic },
  { heading: "keyword", mode: "keyword", summary: report.keyword },
  { heading: "stopped", mode: "keyword-stopped", summary: report.keywordStopped },
] as const;

const row = (label: string, cells: string[]): void =>
  console.log(label.padEnd(20) + cells.map((c) => c.padStart(10)).join(""));
const headings = COLUMNS.map((c) => c.heading);

console.log(`${rag.stats.chunks} passages, ${questions.length} questions, k=${k}\n`);
console.log("Rank of the first expected source (- = not in the top k)");
row("question", headings);
questions.forEach((q, i) => {
  row(
    q.id,
    COLUMNS.map(({ mode }) => {
      const index = report.cases[mode][i].retrievedIds.findIndex((id) => q.relevantIds.includes(id));
      return index === -1 ? "-" : String(index + 1);
    }),
  );
});

console.log("");
row("metric", headings);
for (const [label, key] of [
  [`recall@${k}`, "recallAtK"],
  [`MRR@${k}`, "mrr"],
  [`hit rate@${k}`, "hitRateAtK"],
  [`nDCG@${k}`, "ndcgAtK"],
] as const) {
  row(label, COLUMNS.map(({ summary }) => summary.metrics[key].toFixed(3)));
}

const failed = failures(report.semantic, floors);
if (failed.length) {
  console.error(`\nFAIL (semantic): ${failed.join("; ")}`);
  process.exit(1);
}
console.log(`\nPASS: semantic recall@${k} >= ${floors.recallAtK}, MRR >= ${floors.mrr}`);
