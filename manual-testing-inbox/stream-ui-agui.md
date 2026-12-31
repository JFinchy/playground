# AG-UI transport for the streamed UI

Branch: `JFinchy/swarm-agui`
Files changed: `packages/stream-ui-agui/`, `pnpm-lock.yaml`

## What to verify

stream-ui screens travel as AG-UI events from a replay server to a client, and interactions travel
back. The tests cover this in Node with `@ag-ui/client`; a person has not watched it run, and no
browser or third-party AG-UI consumer has been tried.

## Steps

1. `pnpm --filter @techstore/stream-ui-agui serve` (port 3800; leave it running).
2. In another terminal: `pnpm --filter @techstore/stream-ui-agui client sales-dashboard`.
3. Watch the events arrive at recorded speed:
   `curl -N -X POST http://127.0.0.1:3800/fixtures/product-advisor -H 'content-type: application/json' -d '{"threadId":"t","runId":"r1","messages":[]}'`
4. Run step 3 again and press Ctrl-C part-way.
5. Send an interaction:
   `curl -N -X POST http://127.0.0.1:3800/fixtures/product-advisor -H 'content-type: application/json' -d '{"threadId":"t","runId":"r2","messages":[],"forwardedProps":{"techstore.stream-ui":{"interaction":{"type":"change","surfaceId":"ui-r1","screenId":"product-advisor","nodeId":"budget","value":1200}}}}'`

## Pass criteria

- Step 2 prints `same tree as direct parsing: yes`.
- Step 3 shows `RUN_STARTED`, one `ACTIVITY_SNAPSHOT`, a stream of `ACTIVITY_DELTA`s over a few
  seconds, then `RUN_FINISHED`.
- Step 4: the server logs `run r1 disconnected` and keeps serving.
- Step 5: the server logs the interaction, and the response contains `Received: budget = 1200`.
