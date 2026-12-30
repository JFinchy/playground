# a2a-playground

Three scripted agents that talk to each other over **A2A 1.0** and act on the store over
**MCP**, with every hop traced. No model calls.

```
user ──A2A──> shopper ──A2A──> catalogue ──MCP──> mcp-gateway ──> mcp-techstore ──> catalogue API
                      └─A2A──> checkout  ──MCP──> mcp-gateway ──> mcp-techstore
```

```sh
pnpm --filter a2a-playground demo        # one scripted conversation, prints its timeline, exits
pnpm --filter a2a-playground cli chat    # type your own; /cancel, /trace, /quit
pnpm --filter a2a-playground dev         # just run it; page on http://127.0.0.1:3850
pnpm --filter a2a-playground test
```

Each command starts everything it needs, including the real `mcp-gateway` and
`mcp-techstore` as child processes. Nothing else has to be running, and nothing on the
default ports (3001, 3005, 3500) is touched. `/quit`, Ctrl+C or a signal stops all of it.

The page shows what the process serving it has seen, and one `chat` session is one
conversation there. `demo` stops at the first turn that fails.

## Ports

Consecutive from `PORT` (default 3850). The tests use 3860-3899.

| Port | What |
| --- | --- |
| 3850 | Page: conversations and timelines |
| 3851 | mcp-gateway |
| 3852 | mcp-techstore |
| 3853 | Fixture catalogue (the part of `api-rest` that mcp-techstore reads) |
| 3854 | shopper |
| 3855 | catalogue |
| 3856 | checkout |

| Variable | Effect |
| --- | --- |
| `A2A_REST_URL` | Read a real `api-rest` instead of the fixtures |
| `A2A_MCP_URL` | Use this MCP endpoint instead of starting mcp-techstore and the gateway |
| `A2A_SKIP` | Agents to leave down, e.g. `checkout` |

## The protocol

Built against specification **1.0.1** (protocol version `1.0`) with the official
`@a2a-js/sdk` **1.3.0**, over the JSON-RPC binding.

| | |
| --- | --- |
| Discovery | `/.well-known/agent-card.json` on each agent. The shopper is given peer URLs and picks by skill id, reading the cards on every turn |
| Card checking | The SDK does not validate cards, so `src/a2a/card.ts` checks the fields the proto marks required, and the shopper requires a JSONRPC 1.0 interface |
| Methods | `SendMessage`, `SendStreamingMessage`, `GetTask`, `ListTasks`, `CancelTask`, `SubscribeToTask` |
| Lifecycle | submitted → working → input-required → completed, plus failed, canceled and rejected |
| input-required | The catalogue asks which product, checkout asks for a yes or a promo code. The shopper relays both on its own task |
| Streaming | The task, then status updates (the delegates' progress) and artifacts; the receipt arrives in two chunks |
| Cancellation | Cancelling the shopper's task cancels the delegate's, which aborts its MCP call in flight |

Cancelling does not undo a basket that checkout already made; it expires by itself.
**Checkout buys nothing**: the store has no place-order operation, so a "yes" leaves a
priced basket.

## Where a model would go

`src/brain.ts`. A `Brain` has three async methods (`plan` the request, `pick` a product from
a reply, `decide` on a confirmation), and `startStack({ brain })` takes any implementation.
The scripted one is regular expressions. Which agent gets which step is decided by the
skills on the cards, not by the brain.

## Traces and metrics

Every agent answers `GET /traces` (`?traceId=`, `?limit=`) and `GET /metrics`, in the shape
mcp-gateway uses: `traceId`, `spanId`, `parentSpanId`, `name`, `kind`,
`startTimeUnixNano`, `endTimeUnixNano`, `durationMs`, `status`, `attributes`. A
conversation keeps one trace id and every call carries a W3C `traceparent` (an HTTP header
on A2A, `_meta` on MCP), so the gateway's spans slot under the agents' without translation.

| Attribute | |
| --- | --- |
| `hop.caller`, `hop.callee`, `hop.method` | Who called whom, and how |
| `hop.outcome` | `ok`, `input_required`, `rejected`, `cancelled`, `failed`, `tool_error`, `rpc_error`, `bad_card`, `unavailable`, `timeout`, `incomplete` |
| `hop.request.size`, `hop.response.size` | Body bytes |
| `a2a.task.id`, `a2a.context.id`, `a2a.task.state` | On A2A hops |
| `gen_ai.tool.name`, `mcp.method.name` | On MCP hops |

The gateway's own spans keep their `gateway.*` names; `hopOf` in `src/trace.ts` reads either.

On the page's port:

| Endpoint | |
| --- | --- |
| `GET /` and `/conversations/<traceId>` | Conversations, and one as a timeline |
| `GET /timeline/<traceId>` | The same as text |
| `GET /traces`, `GET /metrics` | All sources merged; `unavailable` names any that did not answer |

Messages, arguments, results and error texts are never recorded. Spans are kept in memory,
the last 1000 per process.

## Security and limits

- The page and the agents bind `127.0.0.1` and refuse a non-loopback `Host` or `Origin`.
  **There is no authentication.**
- `mcp-techstore` binds every interface, as it does when run normally. While the
  playground runs, others on your network can reach port 3852.
- The gateway only lets through the five tools the agents use.
- Tasks live in memory and are lost on restart.
- Timeline bars are to scale over the whole conversation, the time you spend typing
  included, so in a `chat` session most are slivers. The "Took" column has the figures.
- Not implemented: push notifications (refused with `-32003`), the extended card, card
  signatures, card caching, the gRPC and HTTP+JSON bindings, protocol 0.3.
