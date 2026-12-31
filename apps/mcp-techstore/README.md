# mcp-techstore

An MCP server for the TechStore domain — the playground's first **agent-facing** consumer.

Every other app in `apps/` renders pixels for a human. This one renders *affordances for a
model*: the same catalogue and cart, expressed as tool schemas instead of components. Then
phase 3 closes the loop and renders pixels again — but summoned by the model, inside the
conversation.

It is a **consumer**, not a backend. It holds no database connection and speaks to
`api-rest`, `api-trpc`, `api-graphql` and `api-grpc` over the wire, which is what makes
`compare_backends` possible.

```
                    ┌─ api-rest    :3001 ─┐
mcp-techstore :3005 ├─ api-trpc    :3002 ─┼─ packages/db (SQLite)
                    ├─ api-graphql :3003 ─┤
                    └─ api-grpc    :3004 ─┘
```

## Run

```sh
pnpm dev:mcp               # from the repo root: REST, tRPC, GraphQL and this server
pnpm --filter api-grpc dev # in another terminal: the fourth backend
```

| Endpoint | What |
| --- | --- |
| `GET /` | Start here — lists the routes. HTML in a browser, JSON to `Accept: application/json`. |
| `POST /mcp` | The MCP endpoint (Streamable HTTP, stateless): protocol 2026-07-28, plus 2025 clients. Opening it in a browser gives you a `405`. |
| `GET /trace?format=text` | Raw JSON-RPC frames, both directions |
| `GET /healthz` | Service + backend reachability |

| Variable | Default | |
| --- | --- | --- |
| `PORT` | `3005` | |
| `HOST` | `127.0.0.1` | Address to listen on |
| `ALLOWED_ORIGINS` | none | Comma-separated origins to accept besides loopback ones |
| `REST_URL`, `TRPC_URL`, `GRAPHQL_URL`, `GRPC_URL` | ports 3001-3004 | The backends |

```sh
npm test           # hostile requests and the four backends, on ports 3420-3429 (TECHSTORE_TEST_PORT)
npm run smoke      # end-to-end test against a running stack, as a 2025 client and as a 2026-07-28 one
npm run build:ui   # rebuild the cart panel only
```

## Security

**There is no authentication**: anyone who can reach the port can call every tool and
read `/trace`, which holds basket handles.

- Listens on `127.0.0.1`. It refuses to start if anything already answers that port on
  `127.0.0.1` or `::1`, so `localhost` cannot mean two servers.
- On every route, refuses an `Origin` that is not loopback or listed in `ALLOWED_ORIGINS`,
  and sends CORS headers only to one that is. MCP hosts that are not web pages send none.
- On a loopback bind, refuses a `Host` that is not loopback, against DNS rebinding.
- Reads JSON only, 1 MB and 128 levels at most, and answers a bad body in JSON-RPC.
- Bounds the arguments its errors quote back.

## Tools

| Tool | Notes |
| --- | --- |
| `list_backends` | Endpoints + live reachability |
| `search_products` | Substring match; takes `backend` |
| `get_product` | By id; takes `backend` |
| `compare_backends` | Fetches over all four, compares latency/bytes/agreement |
| `create_basket` | Returns the handle every cart call needs |
| `view_cart` / `add_to_cart` / `remove_from_cart` | Cart ops |
| `apply_promo` / `reset_promo` / `clear_cart` | `SAVE10` (10%), `MINUS20` (flat $20) |
| `show_cart` | **MCP App** — renders the interactive cart panel in the conversation |

## Resources — the contracts, side by side

| URI | What |
| --- | --- |
| `techstore://schema/prisma` | The Prisma schema. Source of truth for all four APIs. |
| `techstore://schema/proto` | api-grpc's `.proto`, written first; server and clients are generated from it. |
| `techstore://schema/graphql` | SDL, obtained by **live introspection** of the running server. |
| `techstore://schema/trpc` | The router source — because tRPC has no runtime schema to ask for. |
| `techstore://schema/openapi` | OpenAPI 3.1 document for the REST routes. |
| `techstore://product/{id}` | Resource template; one product as JSON. |

Reading these next to each other is the point. GraphQL hands you a schema because the
server can be *asked* what it serves. tRPC can't be asked at all — its contract is the
TypeScript source, shared at compile time, which is exactly the trade-off it makes. And
REST sits in between: a spec exists only because somebody wrote one.

> The OpenAPI document is **hand-authored**. `api-rest` does not generate one, despite the
> PRD claiming it does. That gap is itself the point — it's the only one of the four
> contracts that can drift silently from the code.

### It found a real bug

The introspected SDL against `schema.prisma`:

| Field | Prisma | GraphQL SDL |
| --- | --- | --- |
| `name` | `String` (non-null) | `String` (**nullable**) |
| `price` | `Float` (non-null) | `Float` (**nullable**) |
| `stock` | `Int` (non-null) | `Int` (**nullable**) |

`t.exposeString("name")` in `api-graphql/src/schema.ts` defaults to nullable, so the
published contract is weaker than the database guarantees — every client null-checks
fields that can never be null. Fix by passing `{ nullable: false }`, or lean on
`t.prismaObject` inference.

## MCP Apps — UI back into the conversation

`show_cart` declares `_meta.ui.resourceUri` pointing at `ui://techstore/cart.html`. The
host fetches that resource, renders it in a **sandboxed iframe**, and pushes the tool
result in. Clicking "remove" in the panel calls `remove_from_cart` — the same tool the
model calls — back through the host over `postMessage`.

- `ui/` is the panel source; `npm run build:ui` bundles it to a single self-contained
  `dist-ui/index.html` via `vite-plugin-singlefile`, because apps render under a
  deny-by-default CSP.
- The panel holds **no authoritative state**. Every mutation round-trips to the server and
  it re-renders from the returned `structuredContent`.
- `_meta.ui.csp.resourceDomains` allows `picsum.photos` so seeded product images load.
- ~203 kB unbundled / ~52 kB gzipped, most of which is the ext-apps SDK inlined.

## Four things worth reading the source for

**1. State lives in handles, not sessions.** MCP has no protocol-level session, so the
server cannot keep per-connection state. `create_basket` returns an opaque `bsk_<uuid>`
that the *model* carries forward on every call. Compare `src/cart.ts` against
`web-react`'s cart stores — localStorage, Zustand middleware, and Context are all
unavailable. The model is the state container.

**2. Errors are results, not exceptions.** A bad basket id returns
`{ isError: true, content: [...] }` rather than throwing. The spec routes tool-execution
errors back to the model so it can self-correct; a thrown error becomes a protocol error
it cannot act on. Hence error strings written to be actionable — `Basket bsk_… not found
or expired. Call create_basket to start a new one.` goes straight into a model's context.

**3. `/trace` taps frames the SDK doesn't expose.** The v2 SDK has no send or receive
hook, so the tap sits at the HTTP layer: the parsed request body going in, and the response
body as it streams out (`tapResponse` in `src/trace.ts`).

**4. `ontoolresult` is a one-shot event.** It must be assigned *before* `app.connect()`.
Register it after the initialize handshake and the SDK warns and drops the payload — the
panel renders empty with no error. See the comment in `ui/cart.ts`.

## What `compare_backends` shows

```
rest      7.22ms   15216B  50 products
trpc      7.43ms   15216B  50 products
graphql   7.52ms   11338B  50 products
grpc       6.4ms   10278B  50 products
```

Same 50 rows from one SQLite file — the agreement check is a tripwire, not a finding.
The byte delta is the real signal. GraphQL is ~25% smaller than REST because Pothos
serializes only the six requested fields, while REST and tRPC return the whole Prisma row
with `createdAt`/`updatedAt` attached. gRPC is ~32% smaller still carrying the whole row,
because protobuf sends field numbers instead of names. Sizes are uncompressed response
bodies, without headers (tRPC's is its result re-serialized). Latency is one local run at a
scale where it is noise; do not rank the four by it.

gRPC is read over real gRPC (HTTP/2), though api-grpc's port also speaks Connect and
gRPC-Web. Its adapter follows `next_page_token` to the end of the list and gives each call
10 seconds.

## Notes

- **One entry point, two protocol eras.** `createMcpHandler` builds a fresh server per
  request. Protocol 2026-07-28 clients are served natively (no `initialize`, discovery through
  `server/discover`); 2025 clients go through the SDK's stateless fallback. Nothing leaks
  between callers; cart state is behind handles instead.
- **In-memory carts.** 30-minute TTL, swept lazily. Redis in anything real.
- **`.js` import specifiers.** Unlike the other apps, local imports here carry explicit
  `.js` extensions. That is what `moduleResolution: NodeNext` actually requires — the
  extensionless style elsewhere in the repo means those apps do not typecheck under `tsc`.
  This one does, cleanly.
- **TypeScript pinned to `~5.9.3`** to match the rest of the monorepo. A bare `latest`
  resolves to 7.x, which rejects the root tsconfig's `baseUrl`.
- **Not verified in a real host.** The panel is verified by contract — correct mime type,
  inlined assets, `_meta.ui` wiring, and a live `callServerTool` round trip. Rendering it
  in Claude needs a tunnel plus a custom connector on a paid plan. The tunnel has to send a
  loopback `Host`, or every request is refused:
  `npx cloudflared tunnel --url http://localhost:3005 --http-host-header localhost:3005`.
  That publishes an unauthenticated server for as long as the tunnel runs.

## Next

`apps/api-mcp` — the same protocol placed as a *peer backend* talking straight to Prisma,
to compare against this consumer-side placement. The diff between the two is the lesson.
