---
# playground-xxnx
title: 'MCP gateway: aggregate the dummies and mcp-techstore'
status: completed
type: feature
priority: normal
created_at: 2026-12-30T01:59:23Z
updated_at: 2026-12-30T03:05:44Z
parent: playground-4qa2
blocked_by:
    - playground-iq5m
---

Thin hand-built gateway in apps/ (DECISIONS.md).
- [ ] Aggregate and namespace tools, resources and prompts
- [ ] Pass through elicitation, progress and Tasks; serve a legacy upstream
- [ ] Per-tool allow list
- [ ] Conformance tests from the dummies pass through the gateway

## Summary of Changes
apps/mcp-gateway: /mcp namespaced + /servers/<name>/mcp passthrough, allow list, /traces and /metrics. 53 tests, 48/48 conformance through passthrough. No real MCP host has connected. /mcp is 2026-07-28 only.
