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
