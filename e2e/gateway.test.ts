/** The dashboard's reading of the gateway, held to what the gateway's own Tracer produces. */
import assert from "node:assert/strict";
import test from "node:test";
import { Tracer, type Outcome } from "../apps/mcp-gateway/src/trace";
import { GATEWAY_PROXY_PATTERN, isOwnPage } from "../apps/web-react/gateway-proxy";
import {
  GatewayError,
  formatBytes,
  formatMs,
  getGatewaySnapshot,
  percentile,
  summarise,
} from "../apps/web-react/src/lib/gateway";

/** One hop through the real Tracer, ending the way `outcome` says. */
function hop(tracer: Tracer, outcome: Outcome, tool = "echo") {
  const span = tracer.start({
    upstream: { name: "core", url: "http://127.0.0.1:3300/mcp" },
    route: "passthrough",
    httpMethod: "POST",
    message: { id: 1, method: "tools/call", params: { name: tool } },
  });
  span.requestBytes = 100;
  span.responseBytes = 300;
  const answers: Partial<Record<Outcome, object>> = {
    ok: { result: {} },
    tool_error: { result: { isError: true } },
    rpc_error: { error: { code: -32602 } },
    input_required: { result: { resultType: "input_required" } },
    task: { result: { resultType: "task" } },
  };
  const answer = answers[outcome];
  if (answer) span.observe({ id: 1, ...answer });
  if (outcome === "http_error") span.httpStatus = 502;
  span.finish(answer || outcome === "http_error" ? undefined : outcome);
}

const snapshot = (tracer: Tracer) => ({ ...tracer.metrics(), spans: tracer.traces() });

const OUTCOMES: Outcome[] = [
  "ok",
  "input_required",
  "task",
  "tool_error",
  "rpc_error",
  "http_error",
  "unavailable",
  "timeout",
  "cancelled",
  "blocked",
];

test("counts as failed exactly what the gateway marks ERROR", () => {
  for (const outcome of OUTCOMES) {
    const tracer = new Tracer();
    hop(tracer, outcome);
    const [span] = tracer.traces();
    assert.equal(span!.attributes["gateway.outcome"], outcome, "the fixture made the wrong hop");
    const expected = span!.status.code === "ERROR" ? 1 : 0;
    const summary = summarise(snapshot(tracer));
    assert.equal(summary.failed, expected, outcome);
    assert.equal(summary.calls[0]!.failed, expected, outcome);
    assert.equal(summary.recent[0]!.failed, expected === 1, outcome);
  }
});

test("totals hops, failures and sizes, and lists the newest hop first", () => {
  const tracer = new Tracer();
  hop(tracer, "ok", "echo");
  hop(tracer, "ok", "echo");
  hop(tracer, "tool_error", "fail");
  const summary = summarise(snapshot(tracer));

  assert.equal(summary.hops, 3);
  assert.equal(summary.failed, 1);
  assert.equal(summary.requestBytes, 300);
  assert.equal(summary.responseBytes, 900);
  assert.equal(summary.sampled, 3);
  assert.deepEqual(summary.recent.map((h) => h.call), ["tools/call fail", "tools/call echo", "tools/call echo"]);
  assert.deepEqual(summary.failures.map((h) => [h.call, h.outcome]), [["tools/call fail", "tool_error"]]);

  const echo = summary.calls.find((row) => row.call === "tools/call echo")!;
  assert.equal(echo.count, 2);
  assert.equal(echo.averageRequestBytes, 100);
  assert.equal(echo.averageResponseBytes, 300);
  assert.ok(echo.p95 >= echo.p50 && echo.max >= echo.p95);
});

test("a gateway with no hops has no percentiles, not zero ones", () => {
  const summary = summarise(snapshot(new Tracer()));
  assert.equal(summary.hops, 0);
  assert.equal(summary.p50, undefined);
  assert.equal(summary.p95, undefined);
});

test("takes percentiles by nearest rank, as /metrics does", () => {
  const values = [5, 1, 4, 2, 3, 6, 7, 8, 9, 10];
  assert.equal(percentile(values, 0.5), 5);
  assert.equal(percentile(values, 0.95), 10);
  assert.equal(percentile([7], 0.5), 7);
  assert.equal(percentile([], 0.5), undefined);
});

test("formats sizes and times", () => {
  assert.equal(formatBytes(0), "0 B");
  assert.equal(formatBytes(999), "999 B");
  assert.equal(formatBytes(1536), "1.5 KB");
  assert.equal(formatBytes(3 * 1024 * 1024), "3.0 MB");
  assert.equal(formatMs(0.4321), "0.43 ms");
  assert.equal(formatMs(12.345), "12.3 ms");
  assert.equal(formatMs(2500), "2,500 ms");
  assert.equal(formatMs(undefined), "–");
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test("reads both routes through the dev server's proxy", async () => {
  const asked: string[] = [];
  const result = await getGatewaySnapshot(async (url) => {
    asked.push(String(url));
    return String(url).includes("metrics") ? json({ since: "2026-01-01T00:00:00.000Z", series: [] }) : json({ spans: [] });
  });
  assert.deepEqual(result, { since: "2026-01-01T00:00:00.000Z", series: [], spans: [] });
  assert.deepEqual(asked.sort(), ["/gateway-api/metrics", "/gateway-api/traces?limit=500"]);
});

test("tells a gateway that is not running from one that answers wrongly", async () => {
  const cases: [string, () => Promise<Response>, GatewayError["kind"]][] = [
    ["no network", () => Promise.reject(new TypeError("Failed to fetch")), "down"],
    ["the proxy, with nothing behind it", async () => new Response("", { status: 500 }), "down"],
    ["refused by the gateway", async () => json({ error: { message: "Origin not allowed" } }, 403), "unreadable"],
    ["the gateway's own failure", async () => json({ error: { message: "Internal error" } }, 500), "unreadable"],
    ["a static host's page", async () => new Response("<!doctype html>", { status: 200 }), "unreadable"],
    ["something else on the port", async () => json({ hello: "world" }), "unreadable"],
    ["a 404", async () => new Response("", { status: 404 }), "unreadable"],
  ];
  for (const [what, fetcher, kind] of cases) {
    await assert.rejects(
      getGatewaySnapshot(fetcher),
      (error: unknown) => error instanceof GatewayError && error.kind === kind,
      what,
    );
  }
});

test("the dev server proxies the two read-only routes and nothing else", () => {
  const proxied = new RegExp(GATEWAY_PROXY_PATTERN);
  for (const path of ["/gateway-api/traces", "/gateway-api/traces?limit=500", "/gateway-api/metrics"]) {
    assert.match(path, proxied);
  }
  for (const path of [
    "/gateway-api/mcp",
    "/gateway-api/servers/core/mcp",
    "/gateway-api/tracesx",
    "/gateway-api/traces/../mcp",
    "/x/gateway-api/traces",
    "/performance-dashboard/gateway",
  ]) {
    assert.doesNotMatch(path, proxied);
  }
});

test("only the dashboard's own page may read through the proxy", () => {
  // A same-origin GET carries no Origin; where one is sent, it has to be this server's.
  assert.ok(isOwnPage(undefined, "localhost:4000"));
  assert.ok(isOwnPage("http://localhost:4000", "localhost:4000"));
  assert.ok(isOwnPage("http://127.0.0.1:4173", "127.0.0.1:4173"));
  for (const origin of ["http://localhost:3999", "http://127.0.0.1:4000", "http://evil.example", "null", ""]) {
    assert.ok(!isOwnPage(origin, "localhost:4000"), origin);
  }
});
