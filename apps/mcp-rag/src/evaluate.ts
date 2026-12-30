import {
  summarizeRetrievalSuite,
  type RetrievalCase,
  type RetrievalSuiteSummary,
  type RetrievalThresholds,
} from "./metrics.js";
import type { Searcher, SearchMode } from "./search.js";

export interface Question {
  id: string;
  query: string;
  relevantIds: string[];
}

export interface EvalReport {
  k: number;
  semantic: RetrievalSuiteSummary;
  keyword: RetrievalSuiteSummary;
  keywordStopped: RetrievalSuiteSummary;
  cases: Record<SearchMode, RetrievalCase[]>;
}

/** Runs every question through each method, asking for exactly what the search tool returns. */
export async function evaluate(searcher: Searcher, questions: Question[], k: number): Promise<EvalReport> {
  const run = async (mode: SearchMode): Promise<RetrievalCase[]> => {
    const cases: RetrievalCase[] = [];
    for (const { id, query, relevantIds } of questions) {
      const passages = await searcher.search(query, { mode, limit: k });
      cases.push({ id, query, relevantIds, retrievedIds: passages.map((p) => p.sourceId) });
    }
    return cases;
  };

  const cases = {
    semantic: await run("semantic"),
    keyword: await run("keyword"),
    "keyword-stopped": await run("keyword-stopped"),
  };
  return {
    k,
    semantic: summarizeRetrievalSuite(cases.semantic, k),
    keyword: summarizeRetrievalSuite(cases.keyword, k),
    keywordStopped: summarizeRetrievalSuite(cases["keyword-stopped"], k),
    cases,
  };
}

export function failures(summary: RetrievalSuiteSummary, thresholds: RetrievalThresholds): string[] {
  return (Object.entries(thresholds) as [keyof RetrievalThresholds, number][])
    .filter(([metric, floor]) => summary.metrics[metric] < floor - 1e-9)
    .map(([metric, floor]) => `${metric} ${summary.metrics[metric].toFixed(3)} is below ${floor}`);
}

/** A renamed heading would otherwise look like a retrieval regression. */
export function missingSources(questions: Question[], chunks: { sourceId: string }[]): string[] {
  const known = new Set(chunks.map((c) => c.sourceId));
  return questions.flatMap((q) => q.relevantIds.filter((id) => !known.has(id)).map((id) => `${q.id}: ${id}`));
}
