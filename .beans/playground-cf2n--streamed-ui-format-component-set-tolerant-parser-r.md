---
# playground-cf2n
title: 'Streamed UI format: component set, tolerant parser, replay fixtures'
status: completed
type: feature
priority: normal
created_at: 2026-12-30T01:59:23Z
updated_at: 2026-12-30T02:44:06Z
parent: playground-n6at
---

A new package shared by every app.
- [ ] About ten components with strong defaults, as a typed schema
- [ ] Parser that renders half-received input and keeps component identity and state across updates
- [ ] Recorded streams with timing, replayed deterministically (no model call in CI or bench)
- [ ] Tests: every prefix of every fixture parses

## Summary of Changes
packages/stream-ui: JSON-ops format, 10-component schema, incremental parser, replayer, 4 fixtures, 93 tests. No renderer yet.
