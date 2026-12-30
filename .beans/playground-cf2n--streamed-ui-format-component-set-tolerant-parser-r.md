---
# playground-cf2n
title: 'Streamed UI format: component set, tolerant parser, replay fixtures'
status: in-progress
type: feature
priority: normal
created_at: 2026-12-30T01:59:23Z
updated_at: 2026-12-30T02:33:30Z
parent: playground-n6at
---

A new package shared by every app.
- [ ] About ten components with strong defaults, as a typed schema
- [ ] Parser that renders half-received input and keeps component identity and state across updates
- [ ] Recorded streams with timing, replayed deterministically (no model call in CI or bench)
- [ ] Tests: every prefix of every fixture parses
