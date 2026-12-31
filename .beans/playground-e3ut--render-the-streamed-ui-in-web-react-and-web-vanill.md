---
# playground-e3ut
title: Render the streamed UI in web-react and web-vanilla, and bench it
status: completed
type: feature
priority: normal
created_at: 2026-12-30T01:59:23Z
updated_at: 2026-12-30T03:22:55Z
parent: playground-n6at
blocked_by:
    - playground-cf2n
---

Metrics: time to first usable control, INP during the stream, CLS, DOM mutations, whether a slider keeps its value.

## Summary of Changes
stream-ui-react, stream-ui-vanilla, apps/gen-ui-lab with bench. Indicative only (load 25-29): no speed difference shown beyond ~15 ms navigation-to-first-control at 1x; React makes fewer mutation records; neither keeps up with stress-catalog at 4x throttle; CLS ~0.14 on stress-catalog in both.
