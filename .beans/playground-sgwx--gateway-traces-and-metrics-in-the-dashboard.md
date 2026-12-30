---
# playground-sgwx
title: Gateway traces and metrics in the dashboard
status: in-progress
type: feature
priority: normal
created_at: 2026-12-30T01:59:23Z
updated_at: 2026-12-30T08:57:51Z
parent: playground-4qa2
blocked_by:
    - playground-xxnx
---

OpenTelemetry spans per hop: latency, tokens, cost, failures. Show them on the web-react dashboard.

The gateway already records per-hop traces and metrics (/traces, /metrics). Remaining: OpenTelemetry export and the dashboard view (web-react, after the audit PRs).
