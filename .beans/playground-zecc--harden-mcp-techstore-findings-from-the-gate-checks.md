---
# playground-zecc
title: 'Harden mcp-techstore: findings from the gate checks'
status: completed
type: bug
priority: normal
created_at: 2026-12-30T06:52:41Z
updated_at: 2026-12-30T07:21:36Z
parent: playground-4qa2
---

Foreign Origin served with ACAO *, listens on all interfaces; bad or oversized body answers with stack trace and paths; deep nesting gives 500; long ids echoed. Reproductions in apps/gate-checks/README.md.

## Summary of Changes
Loopback by default, Origin/Host checks, bounded bodies and arguments, port-taken exit. Tunnel needs --http-host-header; LAN needs HOST=0.0.0.0. Cart panel in a real host, Linux and CI unverified.
