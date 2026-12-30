/** The dummies' conformance suite, run through /servers/<name>/mcp. */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { CHECKS, runConformance, SERVER_NAMES } from "mcp-dummies/conformance";
import { startGateway, type Gateway } from "../src/server.js";
import { dummyUpstreams, startDummies, type Running } from "./helpers.js";

let dummies: Running;
let gateway: Gateway;

before(async () => {
  dummies = await startDummies();
  gateway = await startGateway({ upstreams: dummyUpstreams() }, { port: 3500 });
});
after(async () => {
  await gateway.close();
  await dummies.stop();
});

test("the gateway binds loopback by default", () => {
  assert.equal(gateway.address, "127.0.0.1");
});

test("every conformance check passes through the passthrough routes", { timeout: 120_000 }, async () => {
  const urls = Object.fromEntries(SERVER_NAMES.map((name) => [name, `${gateway.url}/servers/${name}/mcp`]));
  const results = await runConformance({ urls });
  assert.equal(results.length, CHECKS.length);
  assert.deepEqual(
    results.filter((r) => r.error).map((r) => `${r.check.id}: ${r.error}`),
    [],
  );
});
