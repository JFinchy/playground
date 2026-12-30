# Architectural Decisions (Append-Only)

| Date | Decision | Rationale | Rejected Alternatives |
| :--- | :--- | :--- | :--- |
| 2026-12-29 | `api-grpc` uses Connect-RPC | One handler serves Connect, gRPC and gRPC-Web, so browsers need no proxy and the protocols can be compared | Raw grpc-js with a grpc-web proxy |
| 2026-12-29 | MCP work targets spec 2026-07-28; roots, sampling and logging live only in one legacy dummy | The spec deprecates them, and a gateway has to handle old and new servers | Building every dummy on the old protocol |
| 2026-12-29 | The MCP gateway is a small one built here | Learning how it works is the point of the playground | Adopting an off-the-shelf gateway |
| 2026-12-29 | CI and benchmarks replay recorded model streams; local models for development | Free and repeatable | Live model calls in CI |
| 2026-12-29 | The generative UI stream is line-delimited JSON operations | Three parsers (TS, Rust, Elixir) must agree, a bad line stays contained, and nothing is ever executed | Tolerant markup; model-written code |
| 2026-12-29 | The gateway serves one namespaced endpoint plus a passthrough route per upstream | The conformance suite runs unchanged through passthrough; aggregation is tested on its own | Namespacing only; renaming inside the suite |
| 2026-12-29 | RAG uses local embeddings in SQLite, with BM25 as the baseline | Free to run, and the baseline shows whether embeddings earn their cost | Hosted vector store or embedding API |
| 2026-12-29 | Renderers are packages with their own lab app; the storefronts are untouched | Keeps storefront parity and benchmarks clean, and avoids the files the audit PRs change | Rendering inside each storefront first |
| 2026-12-29 | mcp-techstore listens on loopback only and checks Origin and Host | The gate checks showed any website could call it; LAN access now needs HOST=0.0.0.0 and has no authentication | Listening on every interface |
