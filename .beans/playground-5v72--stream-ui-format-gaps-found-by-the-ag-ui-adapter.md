---
# playground-5v72
title: stream-ui format gaps found by the AG-UI adapter
status: in-progress
type: task
priority: normal
created_at: 2026-12-30T03:10:20Z
updated_at: 2026-12-30T03:22:55Z
parent: playground-n6at
---

After the renderer work merges.
- [ ] No failed, cancelled or truncated status
- [ ] A finished stream cannot be reopened, so a reply cannot update the original screen
- [ ] No screen id or format version
- [ ] No outgoing event contract; updates do not say whether the user or the stream caused them
- [ ] Line splitting, code-point cap and BOM handling are not exported
