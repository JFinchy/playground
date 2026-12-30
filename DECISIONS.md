# Architectural Decisions (Append-Only)

| Date | Decision | Rationale | Rejected Alternatives |
| :--- | :--- | :--- | :--- |
| 2026-12-29 | `api-grpc` uses Connect-RPC | One handler serves Connect, gRPC and gRPC-Web, so browsers need no proxy and the protocols can be compared | Raw grpc-js with a grpc-web proxy |
| 2026-12-29 | MCP work targets spec 2026-07-28; roots, sampling and logging live only in one legacy dummy | The spec deprecates them, and a gateway has to handle old and new servers | Building every dummy on the old protocol |
| 2026-12-29 | The MCP gateway is a small one built here | Learning how it works is the point of the playground | Adopting an off-the-shelf gateway |
| 2026-12-29 | CI and benchmarks replay recorded model streams; local models for development | Free and repeatable | Live model calls in CI |
