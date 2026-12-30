# RAG MCP server (`apps/mcp-rag`)

Branch: `JFinchy/swarm-mcp-rag`
Files changed: `apps/mcp-rag/`, `pnpm-lock.yaml`

## What to verify

A model can find and cite answers from the repo's docs and catalogue. The automated tests
drive the server with the SDK's own client; no real MCP host has connected to it.

## Steps

1. `pnpm --filter @techstore/db db:push && pnpm --filter @techstore/db seed` (skip if
   `packages/db/prisma/dev.db` already has products).
2. `pnpm --filter mcp-rag dev` and wait for the line ending `passages)`.
3. `claude mcp add --transport http techstore-rag http://127.0.0.1:3010/mcp`
4. In Claude Code, ask: "Using techstore-rag, which styling engine costs the most at runtime?
   Cite your source."
5. Ask: "Using techstore-rag, what does Tech Gadget 7 cost?" and compare with the storefront.
6. Run `claude mcp remove techstore-rag` when done.

## Pass criteria

It calls `search`, the answer to step 4 is Emotion citing
`README.md#styling-engines-pnpm-style-lab`, and the price in step 5 matches the database.
