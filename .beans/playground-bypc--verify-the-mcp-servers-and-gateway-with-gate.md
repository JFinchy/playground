---
# playground-bypc
title: Verify the MCP servers and gateway with gate
status: draft
type: task
created_at: 2026-12-30T01:59:23Z
updated_at: 2026-12-30T01:59:23Z
parent: playground-4qa2
blocked_by:
    - playground-xxnx
---

@gate/* (github.com/JFinchy/gate) is not on npm (404 on 2026-12-29), so CI cannot install it. Do not `pnpm add @gate/*` from the registry.

- [ ] DECIDE (owner): publish under a scope you own, or vendor packed tarballs
- [ ] @gate/mcp contract and fuzz tests for each server
- [ ] @gate/pii redaction at the gateway
