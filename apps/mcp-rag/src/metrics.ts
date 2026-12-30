// Retrieval metrics with the same names, shapes and arithmetic as @gate/rag (which is not on
// npm), so this file can later be swapped for that package. Relevance here is binary: the
// optional `relevanceGrades` of @gate/core's RetrievalCase is not supported.

export interface RetrievalCase {
  id: string;
  query: string;
  retrievedIds: string[];
  relevantIds: string[];
}

export interface RetrievalMetrics {
  k: number;
  hitRateAtK: number;
  recallAtK: number;
  precisionAtK: number;
  mrr: number;
  ndcgAtK: number;
}

export interface RetrievalCaseResult extends RetrievalMetrics {
  noRelevantDocs: boolean;
}

export interface RetrievalSuiteSummary {
  k: number;
  caseCount: number;
  scoredCaseCount: number;
  noRelevantDocsCount: number;
  metrics: RetrievalMetrics;
  perCase: { id: string; metrics: RetrievalMetrics; noRelevantDocs: boolean }[];
}

export type RetrievalThresholds = Partial<Omit<RetrievalMetrics, "k">>;

const METRIC_KEYS = ["hitRateAtK", "recallAtK", "precisionAtK", "mrr", "ndcgAtK"] as const;

function assertValidK(k: number): void {
  if (!Number.isInteger(k) || k < 1) {
    throw new Error(`Retrieval cutoff k must be a positive integer, got ${k}`);
  }
}

const discount = (index: number): number => 1 / Math.log2(index + 2);

export function computeRetrievalMetrics(input: RetrievalCase, k: number): RetrievalCaseResult {
  assertValidK(k);
  const retrieved = [...new Set(input.retrievedIds)];
  const relevant = new Set(input.relevantIds);

  if (relevant.size === 0) {
    return { k, hitRateAtK: 0, recallAtK: 0, precisionAtK: 0, mrr: 0, ndcgAtK: 0, noRelevantDocs: true };
  }

  let hits = 0;
  let dcg = 0;
  retrieved.slice(0, k).forEach((id, i) => {
    if (!relevant.has(id)) return;
    hits += 1;
    dcg += discount(i);
  });

  let idealDcg = 0;
  for (let i = 0; i < Math.min(relevant.size, k); i++) idealDcg += discount(i);

  const firstHit = retrieved.findIndex((id) => relevant.has(id));

  return {
    k,
    hitRateAtK: hits > 0 ? 1 : 0,
    recallAtK: hits / relevant.size,
    precisionAtK: hits / k,
    mrr: firstHit === -1 ? 0 : 1 / (firstHit + 1),
    ndcgAtK: Math.min(1, dcg / idealDcg),
    noRelevantDocs: false,
  };
}

export function summarizeRetrievalSuite(cases: readonly RetrievalCase[], k: number): RetrievalSuiteSummary {
  assertValidK(k);
  if (cases.length === 0) throw new Error("Cannot summarize an empty RetrievalCase array");

  const perCase = cases.map((c) => {
    const { noRelevantDocs, ...metrics } = computeRetrievalMetrics(c, k);
    return { id: c.id, metrics, noRelevantDocs };
  });
  const scored = perCase.filter((c) => !c.noRelevantDocs);

  const metrics: RetrievalMetrics = { k, hitRateAtK: 0, recallAtK: 0, precisionAtK: 0, mrr: 0, ndcgAtK: 0 };
  for (const key of METRIC_KEYS) {
    metrics[key] = scored.reduce((sum, c) => sum + c.metrics[key], 0) / (scored.length || 1);
  }

  return {
    k,
    caseCount: cases.length,
    scoredCaseCount: scored.length,
    noRelevantDocsCount: cases.length - scored.length,
    metrics,
    perCase,
  };
}
