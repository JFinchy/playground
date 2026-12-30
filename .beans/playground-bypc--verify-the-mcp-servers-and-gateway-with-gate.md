---
# playground-bypc
title: Verify the MCP servers and gateway with gate
status: completed
type: task
priority: normal
created_at: 2026-12-30T01:59:23Z
updated_at: 2026-12-30T06:52:41Z
parent: playground-4qa2
blocked_by:
    - playground-xxnx
---

@gate/* (github.com/JFinchy/gate) is not on npm (404 on 2026-12-29), so CI cannot install it. Do not `pnpm add @gate/*` from the registry.

- [ ] DECIDE (owner): publish under a scope you own, or vendor packed tarballs
- [ ] @gate/mcp contract and fuzz tests for each server
- [ ] @gate/pii redaction at the gateway

Decision (owner did not object): vendor packed tarballs rather than publish.

## Summary of Changes
apps/gate-checks (40 checks), vendor/gate, gateway redactPii (off by default), fixes in rag/dummies/gateway. Report: apps/gate-checks/REPORT.md. mcp-techstore findings open. gate has no LICENSE file. @gate/pii not used (Mac-only binary).
