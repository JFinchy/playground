---
# playground-jlyn
title: Root wiring for the new packages, after the audit PRs land
status: completed
type: task
priority: normal
created_at: 2026-12-30T02:44:06Z
updated_at: 2026-12-30T07:59:50Z
parent: playground-25xo
---

Held because another session is changing these files.
- [ ] README: ports mcp-dummies 3300-3304, mcp-rag 3010, gRPC, gateway; project structure incl. packages/stream-ui
- [ ] Root package.json: dev scripts (mcp-dummies, mcp-rag); optional test script
- [ ] ci.yml: run tests of mcp-dummies, mcp-rag (no-model), stream-ui and later packages
- [ ] ROADMAP and ARCHITECTURE: list the new apps
- [ ] turbo outputs miss apps/mcp-techstore/dist-ui, so a cache hit does not restore it
- [ ] Re-run mcp-rag eval after the README changes; renamed headings fail it

- [ ] gRPC: add api-grpc to dev and dev:all; README ports 3004 and diagram; CI: db push, seed, api-grpc test and smoke

- [ ] adaptive-ui: README port 3700 and structure; ROADMAP (accuracy unmeasured); CI: playwright install and test

- [ ] mcp-gateway: README port 3500; dev:gateway script; CI test step; DECISIONS note on message-level proxy; mcp-dummies README says no gateway exists

- [ ] stream-ui-agui: README port 3800; CI test step

- [ ] gen-ui: README ports 3600/3601/3610 and packages; CI: playwright install and tests for stream-ui*, gen-ui-lab; ROADMAP

- [ ] webmcp: README port 3900, ROADMAP, CI, wiring into the storefronts
- [ ] a2a-playground: README ports 3850-3856, ROADMAP, CI test
- [ ] gate-checks: README, CI test, turbo outputs []
- [ ] gateway tests (3500-3599) and gate-checks (3560-3569) share ports; when run together a gateway test hung instead of failing

- [ ] mcp-techstore: README ports 3400-3409 and 3420-3429; CI test step; port overlap item is done; check whether gateway and rag also miss a wildcard holder of their port

- [ ] stream-ui-leptos: README port 3660; ROADMAP; a CI Rust job (wasm target, trunk 0.20.3, REQUIRE_RUST=1). The gate skips its Rust steps where the wasm target is missing
- [ ] Wire the Leptos renderer into gen-ui-lab (see package README)

## Summary of Changes
CI test jobs (node, browser, native), root test/dev scripts, turbo outputs and env pass-through, docs. Never run on GitHub or Linux. WebMCP storefront wiring and Leptos/Phoenix in gen-ui-lab are separate.
