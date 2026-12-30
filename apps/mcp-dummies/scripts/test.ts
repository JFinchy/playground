/**
 * Starts the dummies on their own ports (3310-3349 stay clear of a running
 * `pnpm start`) and checks three things:
 *   1. every conformance check passes against the dummies;
 *   2. every check fails against a server with no capabilities, so none passes by accident;
 *   3. every check still passes through a byte-level passthrough proxy.
 */
import assert from "node:assert/strict";
import { createServer, request } from "node:http";
import { McpServer } from "@modelcontextprotocol/server";
import { CHECKS, runConformance, SERVER_NAMES, type CheckResult } from "../src/conformance/index.js";
import { listen, statelessEndpoint } from "../src/http.js";
import { startAll } from "../src/servers/index.js";

const BASE_PORT = 3310;
const BARE_PORT = 3320;
const PROXY_PORT = 3321;

function report(title: string, results: CheckResult[], wantPass: boolean): void {
  const wrong = results.filter((r) => Boolean(r.error) === wantPass);
  console.log(`${wrong.length ? "FAIL" : "ok  "} ${title}: ${results.length - wrong.length}/${results.length}`);
  for (const { check, error } of wrong) console.log(`       ${check.id}: ${error ?? "passed but should have failed"}`);
  if (wrong.length || results.length === 0) process.exitCode = 1;
}

/** Forwards method, path, headers and both bodies unchanged, without buffering. */
async function passthrough(port: number, target: number) {
  const server = createServer((req, res) => {
    const upstream = request(
      { host: "127.0.0.1", port: target, method: req.method, path: req.url, headers: req.headers },
      (response) => {
        res.writeHead(response.statusCode ?? 502, response.headers);
        res.flushHeaders();
        response.pipe(res);
      },
    );
    upstream.on("error", () => res.destroy());
    res.on("close", () => upstream.destroy());
    req.pipe(upstream);
  });
  await new Promise<void>((resolve) => server.listen(port, "127.0.0.1", resolve));
  return () => {
    server.closeAllConnections();
    server.close();
  };
}

const dummies = await startAll(BASE_PORT);

const statusFor = async (origin: string) =>
  (await fetch(dummies.core.url, { method: "POST", headers: { origin, "content-type": "application/json" }, body: "{}" })).status;
assert.equal(await statusFor("https://attacker.example"), 403, "a foreign Origin must be refused");
assert.notEqual(await statusFor("http://localhost:5173"), 403, "a loopback Origin must be allowed");

const urls = Object.fromEntries(SERVER_NAMES.map((name) => [name, dummies[name].url]));

report("conformance", await runConformance({ urls }), true);

const bare = await listen(statelessEndpoint(() => new McpServer({ name: "bare", version: "0.0.0" })), BARE_PORT);
report("every check fails on a bare server", await runConformance({ url: bare.url }), false);
await bare.close();

const stops = await Promise.all(SERVER_NAMES.map((_, i) => passthrough(PROXY_PORT + i, BASE_PORT + i)));
const proxied = Object.fromEntries(SERVER_NAMES.map((name, i) => [name, `http://127.0.0.1:${PROXY_PORT + i}/mcp`]));
report("conformance through a passthrough proxy", await runConformance({ urls: proxied }), true);
stops.forEach((stop) => stop());

assert.equal(new Set(CHECKS.map((c) => c.id)).size, CHECKS.length, "check ids must be unique");
await Promise.all(Object.values(dummies).map((dummy) => dummy.close()));
