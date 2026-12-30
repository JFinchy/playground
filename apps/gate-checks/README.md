# gate-checks

Contract, fuzz and protocol checks of [mcp-dummies](../mcp-dummies),
[mcp-rag](../mcp-rag), [mcp-techstore](../mcp-techstore) and the
[gateway](../mcp-gateway), using [gate](../../vendor/gate/README.md)'s `@gate/mcp`.

```sh
pnpm --filter gate-checks test          # fails on anything new, or on a listed finding that is gone
pnpm --filter gate-checks test:strict   # also fails while any open finding exists
```

The run starts every server itself, on loopback ports 3560-3569 (`GATE_CHECKS_PORT`
moves the block), and stops them afterwards. techstore is pointed at a stub backend and
mcp-rag at a stand-in embedder, so it needs no running API, model or key. Server logs go
to a `gate-checks-*` directory under the system's temporary directory.

| File | Checks |
| --- | --- |
| `test/contract.test.ts` | Each server offers exactly its tools and arguments, directly and through the gateway; ordinary calls succeed, stay under 10,000 tokens and carry no PII or injection text |
| `test/fuzz.test.ts` | gate's `fuzzTool` (10 cases) and one 50,000-character value per string argument, on every tool, by every route |
| `test/protocol.test.ts` | Malformed, oversized and deeply nested requests, huge names, and a foreign `Origin` |
| `test/redaction.test.ts` | The gateway's `redactPii`, judged by gate's `toHaveNoPII` |
| `test/gate.test.ts` | Limits of gate that these checks work around |

[`known-findings.json`](known-findings.json) lists what is expected to be found. It does
not skip or loosen a check: everything runs, and the lists must match exactly. `open`
entries are bugs nobody has fixed; `expected` entries are what the server is meant to do.

## Open findings

### mcp-techstore

Not fixed here: that app was out of bounds for this work. With it running on its default
port 3005:

```sh
U=http://127.0.0.1:3005/mcp
H='content-type: application/json'
A='accept: application/json, text/event-stream'
LIST='{"jsonrpc":"2.0","id":1,"method":"tools/list"}'

# A page on any site is served (the spec requires 403); CORS allows every origin.
curl -si $U -H "$H" -H "$A" -H 'origin: https://attacker.example' -d "$LIST" | head -5

# An HTML error page with a stack trace and absolute file paths.
curl -si $U -H "$H" -H "$A" -d '{"jsonrpc":"2.0",'

# The same for any body over 100 KB, so for any long argument.
python3 -c 'print("{\"x\":\"" + "a"*200000 + "\"}")' | curl -si $U -H "$H" -H "$A" -d @-

# HTTP 500.
python3 -c 'print("{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"ping\",\"params\":" + "["*20000 + "]"*20000 + "}")' |
  curl -si $U -H "$H" -H "$A" -d @-
```

The server also binds every interface (`app.listen(port)`), so the first item is
reachable from the local network. Tools that take a `basket_id` or `product_id` quote
it back in full in their error.

Suggested fixes: validate `Origin`, drop the open `cors()`, listen on `127.0.0.1`, give
express an error handler that answers in JSON-RPC, and cap string arguments.

### @modelcontextprotocol/server 2.6.0

A request whose name, URI or method does not fit its header is refused with a message
that quotes the body twice, so 100 KB in is about 200 KB out. Every server built on the
SDK does it, ours included. The gateway's `/mcp` clips it; its passthrough relays what the
upstream said.

### gate

- Its harness speaks protocol 2025-11-25 only. `src/harness.ts` adapts the v2 client so
  that its fuzzer and matchers reach the gateway's `/mcp`.
- Its harness reads the first page of `tools/list` only.
- The card-number pattern matches all-digit UUIDs.
- The PII scanner does not look at numbers.
- `@gate/pii` cannot be used from a tarball built on a Mac: see
  [vendor/gate](../../vendor/gate/README.md).

## Fixed while writing these checks

Each has a regression test in its own app.

| Server | Was |
| --- | --- |
| mcp-rag | Served a foreign `Origin`; answered a bad body with a stack trace; answered deep nesting with 500 |
| mcp-dummies | Asked a declined question again for ever; sent a 100 KB argument straight back |
| mcp-rag, mcp-dummies | Usually reset the connection instead of answering 413 |
| mcp-gateway | Reset the request after a 413; reported deep nesting as an unavailable upstream; relayed an upstream's HTML stack trace; hid an upstream's HTTP status; quoted a huge method back |

## Not covered

Anything past tools for fuzzing (resources, prompts and subscriptions get the protocol
attacks only), real embeddings, the real REST, tRPC and GraphQL backends, and Linux.
