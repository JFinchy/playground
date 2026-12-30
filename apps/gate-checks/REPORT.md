# Report: gate checks and gateway PII redaction (2026-12-29)

Task `task_4c7639ab1e10`, branch `JFinchy/swarm-gate`. Nothing pushed, no paid API called.

A record of that run. The mcp-techstore findings below have since been fixed and the port
block moved to 3400-3409: [README](README.md) is current.

## Built

- `vendor/gate/`: packed `@gate/core` and `@gate/mcp` from commit `dd6f49bf`, `rebuild.sh`,
  `README.md`; pnpm overrides in `pnpm-workspace.yaml`. A fresh clone through `rebuild.sh`
  gave byte-identical tarballs. The owner's gate checkout was not modified.
- `apps/gate-checks`: contract, fuzz, protocol, redaction and gate-limit checks. See its README.
- Gateway `redactPii` (off by default), tool results only. See the gateway README.
- Fixes in mcp-rag, mcp-dummies and mcp-gateway, each with a regression test.

## Findings

- **mcp-techstore (not fixed, out of bounds):** serves a foreign `Origin` with
  `Access-Control-Allow-Origin: *` and listens on every interface; answers a bad or
  over-100 KB body with a stack trace and absolute paths; answers deep nesting with 500;
  quotes a long `basket_id` or `product_id` back. `curl` reproductions are in the
  gate-checks README; the first four behaviours were reproduced with them.
- **Fixed:** see "Fixed while writing these checks" in the gate-checks README.
- **MCP SDK 2.6.0:** quotes a huge name, URI or method twice in its error (100 KB in, about
  200 KB out). Left open.
- **gate:** no LICENSE file; harness is 2025-protocol only and reads one page of tools;
  card pattern matches all-digit UUIDs; scanner ignores numbers.
- **`@gate/pii`:** a tarball packed on this Mac holds only the darwin-arm64 binary, so Linux
  CI would install it and then fail at the first redaction. Not vendored. To use it, build
  `linux-x64-gnu` too (napi cross-build or a CI matrix). The gateway uses the regex scanner
  in `@gate/mcp`, which is plain TypeScript.

## Commands and results

| Command | Result |
| --- | --- |
| `pnpm turbo run build lint typecheck --filter='!web-leptos' --filter='!web-gpui'` | exit 0, 44/44 |
| `pnpm install --frozen-lockfile` | exit 0 |
| `pnpm --filter e2e test` | exit 0, 16/16 |
| `pnpm --filter gate-checks test` | exit 0, 40/40 |
| `pnpm --filter gate-checks test:strict` | exit 1 as intended: the fuzz and protocol tests fail on open findings |
| `tsx --test test/*.test.ts` in mcp-dummies, `DUMMY_HARDENING_PORT=3444` | exit 0 |
| Existing gateway, dummies and rag tests, plus the new gateway and rag ones | exit 0, conformance 48/48 three ways |

The existing gateway and dummy suites use ports outside 3400-3449 and 3550-3599, so they ran
from temporary copies with the ports shifted, not as `pnpm test`.

Test first: before the fixes the new tests failed (rag 0 of 4, dummies 0 of 3, gateway 1 of 5
passing, and the tightened 413 tests once more). The redaction tests' red run hung in setup,
because the gateway rejected the unknown `redactPii` key, so they were not seen failing one by one.
The first `gate-checks` run failed one test, a mistake in its own contract table.

## Not verified

- Anything on Linux, including the `@gate/pii` conclusion (read from its loader and tarball).
- The real embedding model (`mcp-rag test:model` not run) and real techstore backends.
- A real MCP client with redaction on: `manual-testing-inbox/gate-checks.md`.

## Decisions

- **Known findings instead of weaker checks.** `known-findings.json` must match exactly, so
  the default run can be green while new findings and silently fixed ones both fail it.
- **Own 2026 adapter,** because gate's harness cannot reach the gateway's `/mcp`.
- **zod 3 in gate-checks,** so it and gate share one MCP SDK instance.
- **Stub backend and embedder,** so the run needs no database, model or running app.
- **Redaction is one global switch, tool results only, and fails closed.** UUIDs are exempt.
- **Budget of 10,000 tokens** per response.

## Root-level changes for the coordinator

- `manual-testing-inbox/PRIORITIES.md`, under Important:
  `- [ ] gate checks and gateway PII redaction - see gate-checks.md`
- `.github/workflows/ci.yml`: add `pnpm --filter gate-checks test` after the e2e test step.
  CI runs no app tests today.
- `turbo.json`: give `gate-checks#build` `"outputs": []` to silence its warning.
- `README.md`: list `apps/gate-checks` and `vendor/gate`; ports 3560-3569.
- `docs/ROADMAP.md`: follow-ups for the techstore findings.
- The existing gateway tests use 3500-3583 and 3599, which overlaps this task's assigned range.
