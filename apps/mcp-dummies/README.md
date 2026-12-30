# mcp-dummies

Fake MCP servers that between them exercise every MCP capability, plus a
conformance suite to run against them, or against a gateway in front of them.
Protocol revision **2026-07-28**, TypeScript SDK 2.6.0.

```sh
pnpm --filter mcp-dummies build && pnpm --filter mcp-dummies start   # or: dev
pnpm --filter mcp-dummies conformance          # needs the servers running
pnpm --filter mcp-dummies conformance --notes  # plus the proxy notes per check
pnpm --filter mcp-dummies test                 # self-contained, starts its own servers
```

## Servers

All listen on loopback only, at `POST /mcp`. `DUMMY_BASE_PORT` (default 3300)
shifts the whole block. A request whose `Origin` is not loopback gets a 403, a body over
4 MiB a 413. `echo` takes 8,000 characters and `update_note` 8,000 of text (200 of id), so
that neither can send back an outsized result. Declining or cancelling a question ends
the call instead of asking again.

| Server | Port | What it exercises |
| --- | --- | --- |
| `core` | 3300 | `server/discover`, tools (structured output, every content type, errors, `x-mcp-header`), resources, templates, `subscriptions/listen`, list-changed, prompts, completion, pagination, cache hints, per-request `_meta` |
| `interactive` | 3301 | `input_required` (elicitation form and URL, signed `requestState`, from tools, prompts and resources), progress, cancellation |
| `tasks` | 3302 | `io.modelcontextprotocol/tasks`: `tasks/get`, `tasks/update`, `tasks/cancel` |
| `apps` | 3303 | MCP Apps: `ui://` view, CSP metadata, app-only tool |
| `legacy` | 3304 | 2025-era sessions only: roots, sampling, logging |

The `core`, `interactive`, `tasks` and `apps` servers also answer 2025 clients
through the SDK's stateless fallback; the suite does not test them that way.

Ports 3310-3349 belong to `pnpm test`, so it can run beside a started set.

## Conformance suite

One check per capability, in `src/conformance/`. It imports no server code.

| Variable | Meaning |
| --- | --- |
| `MCP_CONFORMANCE_URL` | One endpoint that serves everything |
| `MCP_CONFORMANCE_<SERVER>_URL` | Endpoint for one of `CORE`, `INTERACTIVE`, `TASKS`, `APPS`, `LEGACY` |
| `MCP_CONFORMANCE_SERVERS` | Comma-separated subset to run, e.g. `core,apps` |

With none set it targets ports 3300-3304. The exit code is non-zero on any
failure. In code:

```ts
import { runConformance } from "mcp-dummies/conformance";

const results = await runConformance({ urls: { core: "http://localhost:9000/core/mcp" } });
```

The suite calls tools and prompts by their upstream names and reads resources by
their upstream URIs. A gateway that renames them needs a passthrough route per
server to run this suite as it is.

Run one suite at a time against a set of servers: some checks change server
state and watch for the change.

## What a proxy cannot pass transparently

`pnpm test` runs the suite through a byte-level passthrough proxy and all checks
pass. A gateway that terminates MCP is different: it is a server downstream and
a client upstream. The notes below (also on each check, and printed by
`--notes`) are predictions from the protocol, written before
[mcp-gateway](../mcp-gateway/README.md) was built. That README says what it does
about each; the suite itself runs only against its passthrough routes, not against
its aggregated endpoint.

| Checks | Why |
| --- | --- |
| `legacy.*` | Server-to-client requests and log levels are session state. The gateway needs a session per client on both sides and must relay the reverse direction. This is the hardest group. |
| `core.meta.client`, `apps.client-capability`, `interactive.elicitation.missing-capability`, `tasks.not-declared` | The gateway must forward each request's client capabilities and info, not send its own. |
| `tasks.*` | A `taskId` does not name its server, so an aggregator must remember who minted it. |
| `core.resources.subscribe`, `core.list-changed.*` | It must hold upstream `subscriptions/listen` streams and re-stamp subscription ids. |
| `core.pagination.*` | It must compose cursors. Draining upstream into one page fails the check. |
| `interactive.progress`, `interactive.cancellation` | It must stream responses, translate `progressToken`, and close upstream when the client closes. |
| `interactive.elicitation.*`, `interactive.mrtr.*` | `requestState` must pass through unchanged and retries must reach the same server. |
| `core.tools.param-headers` | `Mcp-Method`, `Mcp-Name` and `Mcp-Param-*` must be rebuilt upstream. |
| `core.cache-hints`, `core.discover` | Merged lists and discovery need merged hints and capabilities. |
| `core.meta.trace-context` | A gateway that starts its own span replaces the parent id. |
| `apps.tool-meta`, `apps.resource`, `apps.app-only-tool` | `_meta.ui` must survive, and renamed URIs or tools must be rewritten inside it. |

## Not covered

- **`notifications/tasks`** (the optional task status push): SDK 2.6.0 has no
  `taskIds` filter on `subscriptions/listen`, so it is not implemented. Clients
  poll with `tasks/get`, which the extension makes the default.
- **The SDK's Tasks support is marked experimental** and may change in a minor
  release. Task state is in memory and tasks are not bound to a caller: there is
  no auth, so the task id is the only credential.
- **Deprecated features on 2026-07-28** (roots and sampling through
  `input_required`, per-request `logLevel`): only the 2025-era forms are here.
- **Authorization, stdio transport, and the Events and Skills extensions.**
- **A real MCP Apps host.** The view is checked over the wire, not rendered.
