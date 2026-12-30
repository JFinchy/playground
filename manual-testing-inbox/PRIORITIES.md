# Manual testing priorities

## Critical

- [ ] Server hardening and Prisma 5.22 - see `swarm-server-hardening.md`
- [ ] CI and root scripts for the new packages - see `root-wiring.md`

## Important

- [ ] Phoenix busy database, telemetry statuses, gRPC loopback - see `phoenix-busy-database-and-loopback.md`
- [ ] Gateway traces and metrics in the dashboard - see `gateway-dashboard.md`
- [ ] Cart dialog in Leptos and Phoenix - see `accessibility-leptos-phoenix.md`
- [ ] Accessibility checks and cart dialog - see `accessibility-checks.md`
- [ ] gRPC in the mcp-techstore comparison - see `mcp-techstore-grpc.md`
- [ ] Generative UI lab: Solid and Svelte renderers - see `stream-ui-solid-svelte.md`
- [ ] Streamed UI renderer in Phoenix LiveView - see `stream-ui-phoenix.md`
- [ ] mcp-techstore hardening - see `mcp-techstore-hardening.md`
- [ ] gate checks and gateway PII redaction - see `gate-checks.md`
- [ ] Streamed UI format gaps - see `stream-ui-format-gaps.md`
- [ ] Generative UI lab: React and vanilla renderers - see `gen-ui-renderers.md`
- [ ] AG-UI transport for the streamed UI - see `stream-ui-agui.md`
- [ ] MCP gateway with a real MCP host - see `mcp-gateway.md`
- [ ] api-grpc Connect-RPC service - see `api-grpc.md`
- [ ] RAG MCP server in a real MCP host - see `mcp-rag.md`
- [ ] MCP server on spec 2026-07-28: cart panel in a real host - see `mcp-2026-07-28.md`
- [ ] Storefront cart, promo and timer fixes from the audit - see `audit-storefront-fixes.md`
- [ ] Product detail parity, Phoenix shop/product LiveView, CI parity gate - see `product-detail-parity.md`
- [ ] Layout parity: one cart drawer, internals behind a toggle - see `layout-parity.md`
- [ ] Storefront styling parity across all six apps - see `storefront-parity.md`
- [ ] Side-by-side compare page (`web-compare`) - see `compare-page.md`
- [ ] Devtools overlay in all six apps - see `devtools-overlay.md`
- [ ] Paint Breakdown lab reports FP/FCP/LCP/layout shifts - see `paint-breakdown-lab.md`

## Minor

- [ ] WebMCP tools wired into the storefronts - see `webmcp-storefront-wiring.md`
- [ ] Leptos and Phoenix renderers in gen-ui-lab - see `gen-ui-lab-leptos-phoenix.md`
- [ ] Leptos streamed UI renderer - see `stream-ui-leptos.md`
- [ ] WebMCP storefront tools with a real agent - see `webmcp-tools.md`
- [ ] A2A playground demo, chat and timeline page - see `a2a-playground.md`
- [ ] Adaptive UI guesses sensibly for a real reader - see `adaptive-ui.md`
- [ ] MCP dummy Apps view in a real host - see `mcp-dummies.md`
- [ ] web-react split entry chunk (lazy lab, dashboard, API clients) - see `react-entry-split.md`
- [ ] Style lab: transitions and dev server across engines (`ENGINE=… pnpm --filter style-lab dev`) - see `style-lab.md`
- [ ] React cart stores selected by `?strategy=` - see `cart-strategies.md`
- [ ] Scaling pages, full-run log–log chart and README results - see `scaling-benchmark.md`
- [ ] GPUI storefront on WebAssembly (`web-gpui`, port 4008) - see `gpui-storefront.md`
- [ ] GPUI: Latin-only fonts and product page spacing - see `gpui-followups.md`
- [ ] Bench ranges, overlap verdicts, A/A run and the plain-JS baseline - see `bench-rigor-and-baseline.md`
- [ ] Cross-app visual parity report (`pnpm parity`) - see `visual-parity.md`
- [ ] `pnpm bench` on your machine - see `bench-runner.md`
- [ ] `pnpm bench:prod` on your machine - see `prod-bench.md`
- [ ] Render counter and header flash (web-react, web-next) - see `render-counter.md`

## Backlog (passed)

- [x] 2026-12-08 - CI workflow goes green on GitHub (PR #7: both jobs passed) - see `ci-workflow.md`
