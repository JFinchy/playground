---
# playground-ab3v
title: 'api-grpc: server-streaming stock ticker and backend comparison'
status: completed
type: feature
priority: normal
tags:
    - pi-kimi
created_at: 2026-12-30T01:59:23Z
updated_at: 2026-12-30T08:11:12Z
parent: playground-a4q6
blocked_by:
    - playground-2gyb
---

- [ ] One server-streaming RPC emitting simulated price ticks (feeds the Stock Tsunami challenge)
- [ ] Add gRPC to the REST/tRPC/GraphQL latency, payload size and agreement comparison in mcp-techstore

## Done when
The CI green gate and the api-grpc smoke script exit 0, with the stream covered by the smoke script.

Streaming RPC is being built with playground-2gyb; the mcp-techstore comparison waits for the audit PRs.

Streaming RPC shipped with playground-2gyb. Remaining: add gRPC to the mcp-techstore backend comparison, after the audit PRs.

## Summary of Changes
gRPC is the fourth mcp-techstore backend over real gRPC. Smoke 90/0 against real backends. No real MCP host check.
