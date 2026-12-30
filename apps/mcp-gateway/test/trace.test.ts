import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { startGateway, type Gateway } from "../src/server.js";
import { connect, dummyUrl, startDummies, type Running } from "./helpers.js";

let dummies: Running;
let gateway: Gateway;

before(async () => {
  dummies = await startDummies();
  gateway = await startGateway(
    {
      upstreams: [
        { name: "core", url: dummyUrl("core"), allowTools: ["echo", "fail"] },
        { name: "gone", url: "http://127.0.0.1:3599/mcp" },
      ],
    },
    { port: 3530 },
  );
});
after(async () => {
  await gateway.close();
  await dummies.stop();
});

const get = async (path: string) => (await fetch(gateway.url + path)).json() as Promise<any>;
const toolSpans = async () => (await get("/traces")).spans.filter((s: any) => s.attributes["mcp.method.name"] === "tools/call");

test("records one span per hop with upstream, method, tool, duration, outcome and sizes", async () => {
  const traceparent = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
  const client = await connect(`${gateway.url}/servers/core/mcp`);
  await client.callTool({ name: "echo", arguments: { text: "do-not-record-me" }, _meta: { traceparent } });
  await client.callTool({ name: "fail", arguments: {} });
  await assert.rejects(client.callTool({ name: "add", arguments: { a: 1, b: 2 } }));
  await client.close();

  const [ok, failed, blocked] = await toolSpans();
  assert.equal(ok.name, "tools/call echo");
  assert.equal(ok.attributes["gateway.upstream"], "core");
  assert.equal(ok.attributes["gateway.route"], "passthrough");
  assert.equal(ok.attributes["gen_ai.tool.name"], "echo");
  assert.equal(ok.attributes["gateway.outcome"], "ok");
  assert.ok(ok.attributes["gateway.request.size"] > 0 && ok.attributes["gateway.response.size"] > 0);
  assert.ok(ok.durationMs >= 0);
  assert.equal(ok.status.code, "UNSET");

  // OpenTelemetry shape: ids in hex, the caller's trace continued.
  assert.equal(ok.traceId, "0af7651916cd43dd8448eb211c80319c");
  assert.equal(ok.parentSpanId, "b7ad6b7169203331");
  assert.match(ok.spanId, /^[0-9a-f]{16}$/);
  assert.match(failed.traceId, /^[0-9a-f]{32}$/);
  assert.match(ok.startTimeUnixNano, /^\d{19}$/);
  assert.ok(BigInt(ok.endTimeUnixNano) >= BigInt(ok.startTimeUnixNano));

  assert.equal(failed.attributes["gateway.outcome"], "tool_error");
  assert.equal(failed.status.code, "ERROR");
  assert.equal(blocked.attributes["gateway.outcome"], "blocked");
});

test("never records argument or result bodies", async () => {
  const text = JSON.stringify(await get("/traces")) + JSON.stringify(await get("/metrics"));
  assert.doesNotMatch(text, /do-not-record-me|deliberate/);
});

test("records a down upstream as unavailable", async () => {
  await assert.rejects(connect(`${gateway.url}/servers/gone/mcp`));
  const span = (await get("/traces?upstream=gone")).spans[0];
  assert.equal(span.attributes["gateway.outcome"], "unavailable");
  assert.equal(span.status.code, "ERROR");
});

test("summarises by upstream, method and tool at /metrics", async () => {
  const { series } = await get("/metrics");
  const echo = series.find((s: any) => s.upstream === "core" && s.method === "tools/call" && s.tool === "echo");
  assert.equal(echo.count, 1);
  assert.deepEqual(echo.outcomes, { ok: 1 });
  assert.ok(echo.durationMs.p50 >= 0 && echo.durationMs.p95 >= echo.durationMs.p50);
  assert.ok(echo.requestBytes > 0 && echo.responseBytes > 0);
});
