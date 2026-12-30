---
# playground-iq5m
title: Dummy MCP servers covering every capability
status: completed
type: feature
priority: normal
created_at: 2026-12-30T01:59:23Z
updated_at: 2026-12-30T02:44:06Z
parent: playground-4qa2
blocked_by:
    - playground-flr6
---

- [ ] Current: tools, resources (templates, subscriptions), prompts, completion, elicitation, progress, pagination, cancellation, Tasks extension, MCP Apps
- [ ] One legacy dummy for the deprecated roots, sampling and logging
- [ ] A conformance test per capability that fails if the capability is missing

## Summary of Changes
apps/mcp-dummies: 5 servers, 48-check conformance by URL. notifications/tasks unsupported by SDK 2.6.0. Apps view not rendered in a host.
