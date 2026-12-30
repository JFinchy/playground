---
# playground-sus1
title: Wire WebMCP tools into the storefronts
status: completed
type: task
priority: normal
created_at: 2026-12-30T07:59:50Z
updated_at: 2026-12-30T10:01:46Z
parent: playground-0qec
---

packages/webmcp README lists the lines each app needs. web-next, web-phoenix, web-leptos untested.

## Summary of Changes
All seven DOM storefronts register the tools (6fc861f), proven in flagged Chromium 151. web-phoenix app.js grew 14.5 KB; lazy load follow-up requested. No real agent tried. CI does not run the leptos/phoenix tool tests.
