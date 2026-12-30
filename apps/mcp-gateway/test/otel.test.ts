/** OTLP export of the hops, against an in-process collector double. Ports 3270-3279. */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { parseConfig } from "../src/config.js";
import { assertNothingListens, fakeUpstream, modern, post, startTestGateway } from "./helpers.js";

const COLLECTOR = 3270;
const UPSTREAM = 3271;
const DEAD = 3279;

interface Delivery {
  path: string;
  body: any;
}

const deliveries: Delivery[] = [];
const collector = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    deliveries.push({ path: req.url ?? "", body: JSON.parse(body) });
    res.writeHead(200, { "content-type": "application/json" }).end("{}");
  });
});
const collectorUrl = `http://127.0.0.1:${COLLECTOR}/v1/traces`;
let upstreams: { name: string; url: string }[];

before(async () => {
  await new Promise<void>((resolve, reject) => collector.once("error", reject).listen(COLLECTOR, "127.0.0.1", resolve));
  const upstream = await fakeUpstream(UPSTREAM, (_req, res, body) => {
    const { id, params } = JSON.parse(body);
    const result = { content: [{ type: "text", text: "secret-result" }], isError: params.name === "fail" };
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ jsonrpc: "2.0", id, result }));
  });
  upstreams = [{ name: "up", url: upstream.url }];
});

after(() => {
  collector.closeAllConnections();
  collector.close();
});

const call = (base: string, name: string, headers: Record<string, string> = {}) => {
  const request = modern("tools/call", { name, arguments: { text: "secret-argument" } });
  return post(`${base}/servers/up/mcp`, request.body, { ...request.headers, ...headers });
};

const spansIn = (from: Delivery[]) =>
  from.flatMap((d) => d.body.resourceSpans.flatMap((r: any) => r.scopeSpans.flatMap((s: any) => s.spans)));

const plain = (attributes: { key: string; value: Record<string, unknown> }[]) =>
  Object.fromEntries(
    attributes.map(({ key, value }) => [key, "intValue" in value ? Number(value.intValue) : value.stringValue]),
  );

test("is off unless the configuration names a collector, whatever the OTEL_ variables say", async () => {
  process.env.OTEL_EXPORTER_OTLP_ENDPOINT = `http://127.0.0.1:${COLLECTOR}`;
  try {
    const gateway = await startTestGateway({ upstreams }, { port: 3272 });
    assert.equal((await call(gateway.url, "echo")).status, 200);
    await gateway.close();
    assert.deepEqual(deliveries, []);
  } finally {
    delete process.env.OTEL_EXPORTER_OTLP_ENDPOINT;
  }
});

test("exports each hop as the span /traces shows, and flushes on close", async () => {
  deliveries.length = 0;
  const gateway = await startTestGateway({ upstreams, otlpTracesUrl: collectorUrl }, { port: 3273 });
  const traceparent = "00-0af7651916cd43dd8448eb211c80319c-b7ad6b7169203331-01";
  await call(gateway.url, "echo", { traceparent });
  await call(gateway.url, "fail");
  // Not sampled by the caller: still a hop the gateway made, so still exported.
  await call(gateway.url, "echo", { traceparent: "00-1af7651916cd43dd8448eb211c80319c-c7ad6b7169203331-00" });
  const { spans: recorded } = (await (await fetch(`${gateway.url}/traces`)).json()) as { spans: any[] };
  await gateway.close();

  assert.ok(deliveries.every((d) => d.path === "/v1/traces"));
  const resource = plain(deliveries[0]!.body.resourceSpans[0].resource.attributes);
  assert.equal(resource["service.name"], "mcp-gateway");

  const exported = spansIn(deliveries);
  assert.equal(exported.length, 3);
  for (const [i, span] of exported.entries()) {
    const record = recorded[i];
    assert.equal(span.traceId, record.traceId);
    assert.equal(span.spanId, record.spanId);
    assert.equal(span.parentSpanId, record.parentSpanId);
    assert.equal(span.name, record.name);
    assert.equal(span.kind, 3, "CLIENT");
    assert.equal(String(span.startTimeUnixNano), record.startTimeUnixNano);
    assert.equal(String(span.endTimeUnixNano), record.endTimeUnixNano);
    // Proto3 JSON may leave out a zero: UNSET.
    assert.equal(span.status.code ?? 0, record.status.code === "ERROR" ? 2 : 0);
    assert.deepEqual(plain(span.attributes), record.attributes);
  }
  assert.equal(exported[0].parentSpanId, "b7ad6b7169203331");
  assert.equal(exported[1].status.code, 2);
  assert.doesNotMatch(JSON.stringify(deliveries), /secret-/);
});

test("a collector that is not there costs no request, is reported once and does not hold up close", async (t) => {
  await assertNothingListens(DEAD);
  const warnings = t.mock.method(console, "warn", () => {});
  const gateway = await startTestGateway(
    { upstreams, otlpTracesUrl: `http://127.0.0.1:${DEAD}/v1/traces` },
    { port: 3274 },
  );
  for (let i = 0; i < 3; i++) assert.equal((await call(gateway.url, "echo")).status, 200);
  const started = Date.now();
  await gateway.close();
  assert.ok(Date.now() - started < 10_000);
  assert.equal(warnings.mock.callCount(), 1);
  assert.match(String(warnings.mock.calls[0]!.arguments[0]), /OTLP export .* failed/);
});

test("accepts only a plain http(s) URL for the collector", () => {
  const parse = (otlpTracesUrl: unknown) => () => parseConfig({ upstreams, otlpTracesUrl });
  for (const bad of [true, "", "collector:4318", "ftp://127.0.0.1/v1/traces", "http://user:pw@127.0.0.1/v1/traces"]) {
    assert.throws(parse(bad), /otlpTracesUrl/, String(bad));
  }
  assert.doesNotThrow(parse(collectorUrl));
});
