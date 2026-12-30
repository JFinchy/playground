---
# playground-ks1d
title: 'Busy-database follow-ups: web-phoenix and api-rest telemetry'
status: in-progress
type: task
priority: normal
created_at: 2026-12-30T08:27:22Z
updated_at: 2026-12-30T09:30:18Z
parent: playground-4qa2
---

web-phoenix was not checked under a busy database. api-rest POST /telemetry answers 400 'Invalid telemetry payload' when the database is busy and drops the metrics. api-grpc has CORS * and no Host/Origin check, so a local web page can call it.
