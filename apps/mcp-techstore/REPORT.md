# Report: gRPC as the fourth backend (2026-12-30)

Task `task_30deb663f08e`, branch `JFinchy/swarm-compare`. Nothing pushed, no paid API called,
no `.env` read.

## Built

- `grpc` backend in `src/adapters.ts`: real gRPC over HTTP/2 to `GRPC_URL` (default
  `http://localhost:3004`), in `list_backends`, `/healthz`, `compare_backends` and every
  `backend` argument.
- `techstore://schema/proto` resource, so the gRPC contract sits beside the others.
- `apps/api-grpc/package.json` exports the generated service as `api-grpc/client`. No other
  change there.
- Tool descriptions, smoke test, README, `test/backends.test.ts`, one `e2e/backend.test.ts`
  case against the real `api-grpc`.
- The existing tests take `TECHSTORE_TEST_PORT` (default 3420, as before).

## Commands and results

| Command | Result |
| --- | --- |
| `pnpm turbo run build lint typecheck --filter='!web-leptos' --filter='!web-gpui'` | exit 0, 73/73 |
| `TECHSTORE_TEST_PORT=3270 pnpm --filter mcp-techstore test` | exit 0, 28/28 |
| `pnpm --filter e2e test` | exit 0, 31/31 |
| `GRPC_URL=http://127.0.0.1:3269 GATE_CHECKS_PORT=3260 pnpm --filter gate-checks test` | exit 0, 40/40, no change to its files |
| `MCP_URL=http://localhost:3254/mcp pnpm smoke` (in `apps/mcp-techstore`) | 90 passed, 0 failed |

The smoke run used the built server and the four real APIs on 3250-3253, on a database
seeded for the run. `api-trpc` and `api-graphql` hardcode their ports, so a preload script
outside the repo moved them.

Test first: 11 of the first 12 new cases failed before the change. The trace case passed
already, because the tap records any request. The compression case was checked by removing
`acceptCompression: []`, which made it fail.

## Decisions

- **The gRPC protocol**, not Connect or gRPC-Web, though the port serves all three.
- **No compression**, as the other backends send none. Bytes are the response body: protobuf
  plus gRPC's 5-byte frame.
- **Products converted to REST's shape**, zero values and ISO timestamps included, so carts
  and the panel need no special case.
- **10 s deadline** per call, and at most 100 pages of 500.
- **Health is a one-product `ListProducts`**: there is no health RPC.
- **Depend on `api-grpc` for the generated client** rather than generate a second copy.

## Not done, and not verified

- The app view (`ui/`) is unchanged: the cart panel lists no backends. It was rebuilt and
  `dist-ui/index.html` came out identical.
- No real MCP host: `manual-testing-inbox/mcp-techstore-grpc.md`.
- `a2a-playground` tests: their ports (3860-3899) are outside this task's range.
- `mcp-techstore test` on its default ports, Linux and CI.

## Seen during the run

- The green gate command, as given, also builds `stream-ui-leptos` (1.3 GB in `target/`) and
  `stream-ui-phoenix` (`_build/`, `deps/`): its filter excludes only the two web apps. On a
  nearly full disk, add `--filter='!@techstore/stream-ui-leptos'` or clean up after.
- I removed the build output and the database I created. The data volume had 5.2 GiB free
  afterwards.

## Changes for the coordinator

- **`apps/gate-checks/src/stack.ts` needs `GRPC_URL`** (outside this task's paths). Without
  it, the techstore under check calls `localhost:3004`, which the file promises not to do. If
  `api-grpc` is running there (as under `pnpm dev`), its real catalogue disagrees with the
  stub's and the `agree: true` contract check fails: reproduced with `GRPC_URL` pointed at a
  real `api-grpc` on 3253, 1 failed, 28 passed in `contract.test.ts`. Adding `GRPC_URL: backendUrl("/grpc")` to the
  `env` of the `techstore` process would point it at the stub.
- `apps/a2a-playground/src/stack.ts`: the same, set `GRPC_URL` to its fixture server.
- Root `package.json`: add `--filter api-grpc` to `dev:mcp` and `dev:gateway`.
- Root `README.md`: the MCP section and diagrams still say three backends.
- `docs/ROADMAP.md`: "Compare gRPC with the other APIs" is done.
- `.beans/playground-ab3v`: the second item is done.
- `manual-testing-inbox/PRIORITIES.md`, under Important:
  `- [ ] gRPC in the mcp-techstore comparison - see mcp-techstore-grpc.md`

---

# Report: mcp-techstore hardening (2026-12-29)

Task `task_7f50bc7530ce`, branch `JFinchy/swarm-harden`, with `JFinchy/swarm` merged up to
`5873228`. Nothing pushed, no paid API called, no `.env` read.

## Built

- `src/guard.ts`: loopback `Origin` and `Host` checks on every route, CORS only for an origin
  that passed, JSON only, 1 MB and 128 levels at most, JSON-RPC errors instead of express's
  HTML page.
- Listens on `127.0.0.1` (`HOST`), accepts extra origins from `ALLOWED_ORIGINS`, and refuses
  to start if anything already answers the port on `127.0.0.1` or `::1`.
- `basket_id`, `code` and `remove_from_cart`'s `product_id` are length-limited. The product
  resource refuses a non-uuid without quoting it.
- The three PR #38 fixes arrived through the merge. My duplicate port and its tests are gone;
  the `productId` schema moved to `adapters.ts` so the resource can share it.
- gate-checks: ports 3400-3409, the seven techstore entries removed from
  `known-findings.json`. No check changed.
- Gateway tests: teardown moved into `test/helpers.ts`; `test/ports.test.ts` covers a taken port.

A long `basket_id` was checked on all seven cart tools with the other arguments valid. With
the length limit removed the test fails, so no removed finding was only masked by the uuid rule.

## Commands and results, on the final tree

| Command | Result |
| --- | --- |
| `pnpm turbo run build lint typecheck --filter='!web-leptos' --filter='!web-gpui'` | exit 0, 61/61 |
| `pnpm --filter e2e test` | exit 0, 24/24 |
| `pnpm --filter mcp-techstore test` | exit 0, 15/15 |
| `pnpm --filter mcp-gateway test` | exit 0, 81/81 |
| `pnpm --filter gate-checks test` | exit 0, 40/40 |

Run on an earlier tree of this branch, before the last merges (which changed only
`apps/a2a-playground`, plus one added techstore test case):

- `MCP_URL=http://localhost:3430/mcp pnpm smoke` against the built server: 80 passed, 0 failed.
  The three backends were a stub on 3431 with a real `graphql` schema.
- `claude mcp add --transport http` then `claude mcp list`, isolated config: connected.
- gate-checks and the gateway tests at the same time: both passed.

One `a2a-playground` shopping turn on ports 3440-3446 failed with `Invalid UUID` until
`5873228` was merged, then reached its confirmation step.

Test first: 13 of the first 15 techstore tests failed before the change (the other two guard
`localhost` and `HOST=::1`). The `::1` and wildcard port cases failed before the probe. All
four gateway port cases failed, three by hanging.

## Seen during the run

- **The disk filled up.** One gate-checks run failed with `ENOSPC` and passed on rerun. The
  data volume had under 1 GiB free of 460 GiB at the end. I deleted nothing to make room.
- **Another session's gate-checks** (`.claude/worktrees/swarm`, old 3560 block) held
  3560-3568 during one gateway run, which failed with the new message rather than hanging.
  The overlap lasts until that tree has this change. I left its processes alone.
- My first tests did not set `REST_URL`, so their servers defaulted to port 3001. Fixed; as
  far as I can tell no request was sent there.

## Not verified

- The cart panel in a real host, the `cloudflared --http-host-header` command, and access from
  a second machine (the test connects to this Mac's LAN address):
  `manual-testing-inbox/mcp-techstore-hardening.md`.
- A browser-based MCP host. CORS is tested by its headers only.
- Linux and CI.
- The `a2a-playground` test suite: its ports (3860-3899) are outside this task's range.

## Decisions

- **`127.0.0.1` by default**, as in the gateway. `localhost` still works from Node 24, curl
  and Claude Code.
- **Probe before listening**, because macOS lets a `127.0.0.1` bind succeed beside a server on
  every address, which also failed `e2e/backend.test.ts`.
- **CORS kept for loopback origins**, for hosts that run in a browser.
- **1 MB body limit**, not the gateway's 4 MB: tool arguments are tiny and `/trace` keeps up
  to 500 request frames. A 1-4 MB call through the gateway gets 413 from techstore.

## Behaviour changes to know

- A tunnel needs `--http-host-header localhost:3005`.
- A host that sends a non-loopback `Origin` needs `ALLOWED_ORIGINS`.
- LAN access needs `HOST=0.0.0.0`, and there is no authentication.

## Changes for the coordinator

- `manual-testing-inbox/PRIORITIES.md`, under Important:
  `- [ ] mcp-techstore hardening - see mcp-techstore-hardening.md`
- `apps/a2a-playground/README.md` still says mcp-techstore binds every interface. It no
  longer does.
- `README.md`: test ports 3400-3409 (gate-checks) and 3420-3429 (mcp-techstore).
- `.github/workflows/ci.yml`: add `pnpm --filter mcp-techstore test`.
- `DECISIONS.md`: techstore is loopback-only by default.
- `.beans/`: `playground-zecc` is done, and so is the port overlap item in `playground-jlyn`.
- `mcp-gateway` and `mcp-rag` also bind `127.0.0.1`, so a wildcard holder probably goes
  unnoticed there too. Not tested.
