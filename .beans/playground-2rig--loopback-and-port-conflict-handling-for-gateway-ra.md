---
# playground-2rig
title: Loopback and port-conflict handling for gateway, rag and api-grpc
status: in-progress
type: bug
priority: normal
created_at: 2026-12-30T07:59:50Z
updated_at: 2026-12-30T08:00:19Z
parent: playground-4qa2
---

mcp-gateway and mcp-rag start even when another process holds their port on 0.0.0.0 or ::. api-grpc listens on every interface. mcp-techstore has a check to copy.
