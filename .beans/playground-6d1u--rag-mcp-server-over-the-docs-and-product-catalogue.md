---
# playground-6d1u
title: RAG MCP server over the docs and product catalogue
status: completed
type: feature
priority: normal
created_at: 2026-12-30T01:59:23Z
updated_at: 2026-12-30T02:44:06Z
parent: playground-4qa2
blocked_by:
    - playground-flr6
---

Local embeddings and SQLite so it costs nothing to run.
- [ ] Ingest repo docs and products
- [ ] Search tool and resources
- [ ] Fixed question set scored for retrieval (gate's @gate/rag once installable)

## Summary of Changes
apps/mcp-rag: local bge-small in SQLite. recall@5/MRR 0.879/0.805 vs BM25 0.638/0.610 on 29 self-written, mostly paraphrased questions.
