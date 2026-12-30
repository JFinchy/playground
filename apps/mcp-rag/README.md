# mcp-rag

An MCP server that does retrieval over this repository: its documentation and its product
catalogue. Where `mcp-techstore` gives a model the store's actions, this one gives it
something to quote. Everything runs locally; nothing is sent to a hosted service.

## Run

```sh
pnpm --filter mcp-rag dev        # http://127.0.0.1:3010/mcp
pnpm --filter mcp-rag ingest     # optional: index ahead of time, and prune old vectors
```

The first run downloads the embedding model (about 35 MB) into `apps/mcp-rag/.data/`.
`build`, `typecheck` and `test` never do.

Products come from `packages/db/prisma/dev.db`. Without it the server says so and searches
documentation only. It indexes at startup, so restart it after editing docs or products.

| Variable | Default |
| --- | --- |
| `PORT` | `3010` |
| `HOST` | `127.0.0.1` |
| `CATALOGUE_DB` | `packages/db/prisma/dev.db` |
| `RAG_INDEX` | `apps/mcp-rag/.data/index.db` |
| `MODEL_CACHE_DIR` | `apps/mcp-rag/.data/models` |

Give the paths as absolute: relative ones resolve from `apps/mcp-rag`.

| Endpoint | What |
| --- | --- |
| `POST /mcp` | MCP over Streamable HTTP, stateless: protocol 2026-07-28, plus 2025 clients |
| `GET /healthz` | What is indexed, and with which model |

## What it offers

**Tool `search`**: `query`, and optionally `limit` (1-20, default 5), `kind` (`docs` or
`catalogue`) and `mode` (`semantic`, the default, or `keyword`). Each result is a passage
with its `sourceId` (a GitHub-style anchor such as `ARCHITECTURE.md#load-bearing-boundaries`,
or `catalogue#tech-gadget-3`), heading trail, line range, score and the `uri` of the whole
document. Results hold one passage per source, the best one.

**Resources**: every indexed document as `rag://docs/<repo path>`, and every product as
`rag://catalogue/<name>`.

## How it works

- **Corpus:** `README.md`, `ARCHITECTURE.md`, `docs/**/*.md`, `apps/*/README.md`, and one
  passage per product.
- **Chunking:** by Markdown heading, so a passage has a citable anchor. A section over 1,000
  characters splits at blank lines; a long table splits by rows and repeats its header. Code
  fences are never read as headings. There is no overlap between chunks: each one is indexed
  with its file path and heading trail for context.
- **Embeddings:** [`Xenova/bge-small-en-v1.5`](https://huggingface.co/Xenova/bge-small-en-v1.5)
  through transformers.js on CPU, int8, pinned to one revision. One passage at a time, because
  an int8 model gives a text a different vector depending on what shares its batch.
- **Index:** vectors in SQLite (`node:sqlite`), keyed by model and passage text, so only
  changed text is embedded again. Search compares the query with every vector, which is
  instant at a few hundred passages; a vector index would earn nothing here.

## Evaluation

```sh
pnpm --filter mcp-rag eval          # needs the model
pnpm --filter mcp-rag test:model    # build, then end-to-end tests and the eval
pnpm --filter mcp-rag test          # no model
```

29 questions with expected sources (`eval/questions.json`), scored over the top 5 results.
Semantic search is compared with BM25, plain and with filler words and plurals stripped
("stopped"). Measured 2026-12-29 on 287 passages:

| Metric | Semantic | Keyword | Keyword, stopped |
| --- | ---: | ---: | ---: |
| recall@5 | **0.845** | 0.603 | 0.672 |
| MRR@5 | **0.759** | 0.569 | 0.533 |
| hit rate@5 | 0.862 | 0.621 | 0.724 |
| nDCG@5 | 0.767 | 0.564 | 0.555 |

On 223 passages, before the apps and docs added later that day, semantic recall@5 was 0.879
and MRR@5 0.805. The questions did not change; there is more to confuse them with.

`eval` exits 1 if semantic recall@5 drops under 0.82 or MRR@5 under 0.72 (`--min-recall`,
`--min-mrr`), and 2 if an expected source no longer exists, usually a renamed heading.

How far to trust it:

- **The margin flatters embeddings.** One person (the model that built this) wrote the
  questions, mostly as paraphrases that avoid the source's wording. That is where keyword
  search is weakest. Real queries full of identifiers would narrow the gap.
- **Embeddings do not win everywhere.** Each keyword column puts some source higher than
  semantic search does, and the stopped baseline finds two that semantic search misses. All
  three answer the three catalogue lookups at rank 1. Those products differ only by number,
  so they say little.
- **Labels are strict.** At least one question counted as a miss retrieved another section
  that does answer it. The questions were written before the first run and not edited after.
- **29 questions is small.** One question moves recall by about 0.03.
- **The floors were set from the 223-passage run.** They catch a regression; they are not a
  target that was met. The margin is now small: one more lost question would fail recall.

The eval indexes the live docs, so editing them moves the numbers. It uses a fixed copy of
the seeded catalogue (the real seed draws prices at random) and leaves this README out.

`src/metrics.ts` uses the names, shapes and arithmetic of `@gate/rag`
(`computeRetrievalMetrics`, `summarizeRetrievalSuite`), with binary relevance only.
`pnpm --filter mcp-rag eval --json report.json` writes the cases and summaries.

## Limits

- The corpus is read at startup; there is no file watching.
- Semantic search always returns `limit` results, however poor. There is no score cutoff.
- A renamed heading changes its `sourceId`.
- No authentication. It listens on loopback only unless `HOST` says otherwise, and refuses
  a request whose `Origin` is not loopback.
- On a loopback bind it refuses to start if anything already answers its port on
  `127.0.0.1` or `::1`, so `localhost` cannot mean two servers.
- A request body is 4 MiB at most.
