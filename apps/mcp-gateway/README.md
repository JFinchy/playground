# mcp-gateway

A small MCP gateway, written by hand to see how one works. It puts the
[dummies](../mcp-dummies), [mcp-techstore](../mcp-techstore) and [mcp-rag](../mcp-rag)
behind one address, with a per-tool allow list and per-hop tracing. Protocol
**2026-07-28**, TypeScript SDK 2.6.0.

```sh
pnpm --filter mcp-dummies build && pnpm --filter mcp-dummies start   # upstreams on 3300-3304
pnpm --filter mcp-gateway dev                                        # http://127.0.0.1:3500
pnpm --filter mcp-gateway test                                       # self-contained
```

Upstreams that are not running are reported as unavailable; the rest keep working.

| Endpoint | What |
| --- | --- |
| `POST /mcp` | Every upstream, namespaced. 2026-07-28 clients only |
| `/servers/<name>/mcp` | One upstream under its own names. Whatever that upstream speaks, 2025 sessions included |
| `GET /traces` | Recent spans; `?limit=`, `?upstream=`, `?traceId=` |
| `GET /metrics` | Counts, outcomes, latency and sizes per upstream, method and tool |
| `GET /` | The routes |

| Variable | Default |
| --- | --- |
| `PORT` | `3500` |
| `HOST` | `127.0.0.1` |
| `GATEWAY_CONFIG` | [`gateway.config.json`](gateway.config.json) |

## Configuration

```json
{
  "upstreams": [{ "name": "core", "url": "http://127.0.0.1:3300/mcp", "allowTools": ["echo", "add"] }],
  "allowedOrigins": [],
  "listTimeoutMs": 5000,
  "maxTraces": 1000,
  "redactPii": false
}
```

`otlpTracesUrl` is one more key, not set by default: see [OpenTelemetry export](#opentelemetry-export).

`name` is lowercase letters, digits and hyphens, starting with a letter. `allowTools`
left out means every tool; `[]` means none. A blocked tool is not listed and a call to
it is refused with `-32602` without reaching the upstream. The list covers **tools
only**: an upstream's resources and prompts stay readable. A wrong or unknown key stops
the gateway at startup, so a typo cannot silently allow everything.

## PII redaction

Off by default. `"redactPii": true` replaces personal data in **tool results** with
tokens such as `[EMAIL_1]` and `[SSN_1]`, on both routes. One value gets one token within
a response. Redaction is one way: the gateway keeps no map back.

The detector is the regex scanner from [`@gate/mcp`](../../vendor/gate/README.md): email
addresses, US social security numbers, card numbers that pass the Luhn check, North
American phone numbers and a few API key formats, in any string or object key.

It covers the results and errors of `tools/call` and `tasks/get`, and tool-shaped results
replayed on a 2025 stream. It fails closed: a result nested more than 32 levels deep, or
a reply the gateway cannot parse, is replaced by a `-32603` error.

It does **not** cover:

- Names, postal addresses, dates of birth or anything else without one of those shapes.
- **Numbers.** A card number sent as a JSON number passes through.
- Binary content (image and audio `data`, resource `blob`), even if it is a picture of a
  document.
- Resources, prompts, notifications, logs, progress messages, and anything a server
  asks of the client (elicitation or sampling) outside a tool result.
- `requestState` and `taskId`, which have to reach the server again unchanged.

UUIDs are left alone, because an all-digit one looks like a card number. A redacted value
can break a client that validates `structuredContent` against the tool's `outputSchema`
(a field declared as an email address, say).

## Two routes, two amounts of work

**Passthrough** reads each message (for policy and tracing), re-serializes it and
streams the reply back. It holds no protocol state, so sessions, server-to-client
requests, progress, cancellation and `requestState` cross as they are.

**Aggregated** has to be an MCP server to the client and a client to each upstream:

| Concern | How |
| --- | --- |
| Names | `echo` → `core__echo`, task id `x` → `tasks__x`, `note://a` → `core+note://a`, `ui://d/v` → `ui://apps/d/v` |
| Pagination | One gateway page is one page from each upstream that has one; the cursor carries theirs |
| Discovery | Capabilities merged; lowest `ttlMs`; `private` if any answer is, or any upstream is missing |
| Down upstream | Skipped, and named in `_meta["dev.techstore.gateway/unavailable"]` |
| Client capabilities | The client's `_meta` envelope is forwarded, so upstreams decide from what the client can do |
| Subscriptions | One `subscriptions/listen` per upstream, merged; if one breaks, the client's stream is cut so it listens again |
| Headers | `Mcp-Name` checked against the body, then rebuilt; `Mcp-Param-*` forwarded |

Nothing is stored to route a request: the name, URI or task id says where it belongs.

## The 2025 upstream on `/mcp`

The `legacy` dummy keeps sessions and asks the client questions, which a stateless
client cannot receive. The gateway opens a session per request with that client's
capabilities, and turns `roots/list`, `sampling/createMessage` and elicitation into
`input_required`, holding the upstream streams open until the client retries. A
`logLevel` in the request's `_meta` becomes `logging/setLevel`.

What does **not** work there (use `/servers/legacy/mcp`, which does all of it):

- **Anything that depends on a session lasting between requests.** `roots_change_count`
  always answers 0, and there is no way to send `roots/list_changed`.
- **Change notifications** (`list_changed`, resource updates) from a 2025 upstream. The
  gateway holds no standing session, so it does not advertise them for one.
- **A retry after a restart, or on another gateway process.** The waiting call lives in
  memory: 5 minutes, at most 100 at once.

Roots, sampling and logging are tested against the `legacy` dummy. No dummy elicits, so
`test/legacy.test.ts` checks that with a hand-rolled 2025 upstream.

## Conformance

`test/passthrough.test.ts` runs the dummies' suite through the passthrough routes:
**all 48 checks pass**, none skipped.

The suite cannot run against `/mcp` as it is, because it uses upstream names.
`test/aggregate.test.ts` covers that route instead.

## Traces

One span per HTTP exchange with an upstream, shaped like an OpenTelemetry span:
`traceId`, `spanId`, `parentSpanId`, `name`, `kind`, `startTimeUnixNano`,
`endTimeUnixNano`, `status` and flat `attributes` (`gateway.upstream`,
`mcp.method.name`, `gen_ai.tool.name`, `gateway.outcome`, `gateway.request.size`,
`gateway.response.size`, ...). The trace continues from the caller's `traceparent`.

Arguments, results, resource URIs and error messages are never recorded, and there is
no switch to record them. Spans are kept in memory only.

The gateway forwards `traceparent` unchanged, so an upstream's own spans are siblings of
the gateway's rather than its children. Making them children would mean rewriting it.

`web-react` draws `/traces` and `/metrics` on **Dashboard → MCP gateway**
(<http://localhost:4000/performance-dashboard/gateway>). Its dev and preview servers proxy
those two paths, and nothing else, under `/gateway-api/`, and refuse another page's
`Origin` there. Started with `vite --host`, they would let the network read both.

## OpenTelemetry export

Off by default. A configuration with `otlpTracesUrl` sends every span above to that
OTLP/HTTP endpoint as JSON, with the same trace, span and parent ids, under the service
name `mcp-gateway`:

Copy `gateway.config.json`, add the key, and point `GATEWAY_CONFIG` at the copy:

```json
{ "upstreams": [...], "otlpTracesUrl": "http://127.0.0.1:4318/v1/traces" }
```

```sh
GATEWAY_CONFIG=$PWD/gateway.otel.json pnpm --filter mcp-gateway dev
```

- The URL is the full traces path. `OTEL_EXPORTER_OTLP_ENDPOINT` alone does not turn export
  on; `OTEL_EXPORTER_OTLP_HEADERS` is read by the exporter once it is on. Credentials in the
  URL are refused.
- Every hop is exported, including one whose caller's `traceparent` says it is not sampled.
- Spans are batched (every 5 seconds) and the rest are flushed on shutdown. A collector
  that is down costs no request anything: one warning per outage, and the spans are lost.
- Traces only. There is no OTLP metrics export; `/metrics` stays the gateway's own JSON.
- What is sent is what `/traces` shows: names, outcomes, sizes and the upstream's host and
  port. No arguments or results. There are no token or cost attributes: no model is called.

Tested against a collector double in [`test/otel.test.ts`](test/otel.test.ts), not against
a real OpenTelemetry Collector or a hosted service.

## Security

- Binds `127.0.0.1`. **There is no authentication**: anyone who can reach the port can
  call any allowed tool and read `/traces`.
- Refuses to start if anything already answers its port on `127.0.0.1` or `::1`, so
  `localhost` cannot mean two servers.
- Refuses a non-loopback `Origin` (unless listed in `allowedOrigins`) and, on a loopback
  bind, a non-loopback `Host`, against DNS rebinding.
- Only MCP headers are forwarded: `Authorization`, cookies and the rest stop here.
- Accepts one JSON message per POST (no batches), nested 128 levels at most, and sends on
  its own serialization.
- Does not relay an upstream's error page: a failed reply that is not JSON-RPC becomes a
  JSON-RPC error naming the upstream and status.

## Limits

- No upstream authentication, stdio upstreams or load balancing.
- No time limit on a call, only on connecting to an upstream the gateway has not met and
  on lists and discovery. A hung upstream adds `listTimeoutMs` to each of those.
- A request is read in full (4 MB at most), and JSON numbers beyond double precision
  lose precision in re-serialization.
- On `/mcp`, URIs in `structuredContent` or text (mcp-rag's search results, say) are not
  renamed. Prefix them with `<server>+` to read them.
- On `/mcp`, an MCP Apps view that calls a tool by its own name (`increment_counter`)
  depends on the host adding the `apps__` prefix.
