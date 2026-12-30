# Benchmark pass, 2026-12-30

Branch `JFinchy/swarm-bench`. Beans: playground-ajw2, playground-zjwx, playground-5gpf.

## Built

- README: production, overlap, overhead and frame tables re-measured; React's dev → production
  row; the new section "Where each app loses, and what the numbers do not show" (#23).
- `apps/gen-ui-lab/README.md`: new 1x and 4x results and the cause of the `stress-catalog` CLS.
- A bug fix, test first (`e2e/app-api.ts`, `e2e/app-api.test.ts`): `bench:prod` and
  `bench:frames` honoured `API_URL` only for their own calls. The pages still used
  `localhost:3001`, and `bench:frames` did not block their telemetry. The test failed with all
  three calls reaching a stand-in for :3001, including one sent on `pagehide`, then passed.

## Commands and results

`API_URL=http://localhost:3150` throughout: my own api-rest on a freshly pushed and seeded
`packages/db/prisma/dev.db` in this worktree.

| Command | Load (1 min) | Result |
| --- | --- | --- |
| `RUNS=7 pnpm bench:prod --aa` | 5.2 at start, up to 16.7 | exit 0; used only to see which separations repeat |
| `RUNS=7 pnpm bench:frames` | 3.7–6.9 | exit 0; published |
| `RUNS=7 pnpm bench:prod --aa` again | 2.9–3.8 | exit 0; published (rule fixed before the run: the lower peak load) |
| `APPS=web-react RUNS=7 pnpm bench` | 3.4–3.6 | exit 0; React's dev row |
| `pnpm --filter gen-ui-lab bench` | 2.2–6.6 | exit 0 |
| `pnpm --filter gen-ui-lab bench --throttle 4` | 2.1–6.0 | exit 0 |
| green gate (the four filters) | | exit 0, 69/69 tasks |
| `pnpm --filter e2e test` | | exit 0, 46/46 |

Every set started below a load of 6. Raw JSON is ignored by git and stays in
`e2e/bench-results/` and `apps/gen-ui-lab/bench-results/` of this worktree.

## Incidents

- **I started the whole test suite by accident.** `test` is a shell alias for `npm test` on this
  machine, and I used it to check for a file. I stopped that process tree by PID after about two
  minutes. It had run the adaptive-ui, stream-ui, webmcp, gate-checks, mcp-dummies and mcp-rag
  tests; no API package had run, the worktree had no database yet, and the log never mentions
  :3001. The one failure in that log is the file that was running when it was stopped.
- **Phoenix assets:** `mix assets.deploy` could not download Tailwind (Erlang rejected GitHub's
  certificate chain). I copied the same Tailwind 4.3.5 and esbuild binaries from the main
  checkout's `apps/web-phoenix/_build` into this worktree's.

## Not verified or not done

- The scaling table, the cart-store click times, the bundle table and the line counts were not
  measured again. The README says which predate React's split.
- Why click times are about 15 ms lower in every app than on 2026-12-29, and why React loads
  faster than in the previous day's "Full split" row, was not looked into.
- The frame bench ran once.
- Earlier `bench:frames` runs did not block telemetry, so they could have posted rows to the
  database behind :3001. I did not check, and did not touch it.
- No human has read the new README section.

## Decisions

- The address is remapped with Chromium's `--host-resolver-rules`, not `page.route`: it covers
  unload-time requests and adds no per-request work to the timings.
- The WebMCP loader's +427 B was checked by building web-react with the loader stubbed out
  (409,503 against 409,076 bytes).
- The CLS cause was checked by replaying the stream with only the table's height fixed
  (0.133 → about 0.004 in all four renderers).

## For the coordinator

- Beans: the three above can be closed. `docs/ROADMAP.md` still has #23 unchecked.
- CI: the Node test job has no Chromium, so `app-api.test.ts` skips its browser case there. Add
  `pnpm --filter e2e exec tsx --test app-api.test.ts` to the Chromium job.
- `strategies.ts`, `canvas-parity.ts` and `style-lab.ts` also take `API_URL` without moving the
  pages' calls. `apiArgs` would fix each; I left them alone.
- `e2e/README.md`, "Using an API on another port", should name `bench:prod` and `bench:frames`.
- `apps/gen-ui-lab/scripts/bench.ts` prints "INDICATIVE ONLY" on every run, quiet or not.
- If the `stress-catalog` shift is worth removing, it is a change to the recorded stream (put the
  stock table last) or to the table's styles; both are outside this task.
- `manual-testing-inbox/`: nothing added. The changes are documents and bench scripts, and the
  scripts were exercised by the runs above.
