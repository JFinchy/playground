---
# playground-flr6
title: Upgrade mcp-techstore to MCP spec 2026-07-28
status: completed
type: task
priority: high
created_at: 2026-12-30T01:59:23Z
updated_at: 2026-12-30T02:10:46Z
parent: playground-4qa2
---

The server is on the v1 SDK (@modelcontextprotocol/sdk). Move to the SDK line that speaks 2026-07-28, confirm against its docs, and keep older clients working if the SDK offers it.

- [x] Check SDK and ext-apps package versions and migration notes
- [x] Migrate server, resources, cart panel and trace tap
- [x] smoke script passes, update the README

## Done when
CI green gate and `pnpm --filter mcp-techstore smoke` exit 0.

## Summary of Changes

Branch JFinchy/mcp-2026 (worktree .claude/worktrees/mcp-2026), NOT committed yet. SDK v2 + ext-apps 2.2. Smoke 80/80 across legacy and 2026-07-28; original v1-SDK smoke 38/38 against the built server; CI gate passes. Cart panel not rendered in a real host (manual-testing-inbox).
