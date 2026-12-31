/** `redactPii`: PII is taken out of tool results, on both routes, and only there. */
import assert from "node:assert/strict";
import { before, describe, test } from "node:test";
import { startGateway, type Gateway } from "../src/server.js";
import { fakeUpstream, modern, post, startTestGateway } from "./helpers.js";

const EMAIL = "jane.doe@example.com";
const SSN = "123-45-6789";
const CARD = "4111 1111 1111 1111";
const PHONE = "(415) 555-0132";
const KEY = "sk-abcdefghijklmnop1234";
const PII = [EMAIL, SSN, CARD, PHONE, KEY];
const UUID = "12345678-1234-4123-8123-456789012349";
const PNG = "iVBORw0KGgo/4111111111111111/AAAA";

const text = (value: string) => ({ type: "text", text: value });
const nested = (depth: number, leaf: unknown): unknown => (depth ? { n: nested(depth - 1, leaf) } : leaf);

/** What the fake upstream answers, by tool name (or by method). */
const RESULTS: Record<string, object> = {
  customer: {
    content: [text(`Mail ${EMAIL} or ring ${PHONE}. SSN ${SSN}, card ${CARD}, key ${KEY}`)],
    structuredContent: { email: EMAIL, contacts: [{ [EMAIL]: SSN }], again: EMAIL },
  },
  failing: { isError: true, content: [text(`no account for ${EMAIL}`)] },
  opaque: {
    resultType: "input_required",
    requestState: `state.${SSN}`,
    inputRequests: { who: { method: "elicitation/create", params: { message: `Is this ${EMAIL}?` } } },
  },
  ids: {
    content: [
      text(`order ${UUID}`),
      text(`login ${UUID}@example.com`),
      { type: "image", data: PNG, mimeType: "image/png" },
      { type: "resource", resource: { uri: "x://y", blob: PNG } },
    ],
    structuredContent: { id: UUID },
  },
  deep: { content: [], structuredContent: nested(40, EMAIL) },
  // A tool's own data using names the protocol also uses.
  lookalikes: { content: [], structuredContent: { blob: EMAIL, taskId: EMAIL, requestState: EMAIL, row: { type: "image", data: EMAIL } } },
  lookalike_error: { isError: true, content: [], structuredContent: { list: [{ type: "audio", data: EMAIL }] } },
  // The same names elsewhere the server chooses what goes: metadata, a failed task's error, extra keys.
  lookalike_elsewhere: {
    content: [{ type: "text", text: "ok", _meta: { blob: EMAIL } }],
    _meta: { taskId: EMAIL, row: { type: "image", data: EMAIL } },
    error: { code: -32603, message: "failed", data: { blob: EMAIL, requestState: EMAIL } },
    extra: { taskId: EMAIL, "content.*.data": EMAIL },
  },
  "tasks/get": { taskId: "t1", status: "completed", result: { content: [text(`report for ${EMAIL}`)] } },
  "resources/read": { contents: [{ uri: "doc://a", text: `by ${EMAIL}` }] },
};

let upstream: Awaited<ReturnType<typeof fakeUpstream>>;
let redacting: Gateway;
let plain: Gateway;

before(async () => {
  upstream = await fakeUpstream(3596, (req, res, body) => {
    const sse = (data: string) => res.writeHead(200, { "content-type": "text/event-stream" }).end(data);
    const json = (status: number, data: string) => res.writeHead(status, { "content-type": "application/json" }).end(data);
    const event = (message: unknown) => `event: message\ndata: ${JSON.stringify(message)}\n\n`;
    // A 2025 stream replaying a tool result that no request on it asked for.
    if (req.method === "GET") return void sse(`id: 7\n${event({ jsonrpc: "2.0", id: 1, result: RESULTS.customer })}`);

    const { id, method, params } = JSON.parse(body);
    const reply = (result: unknown) => ({ jsonrpc: "2.0", id, result });
    if (method === "server/discover") {
      return void json(200, JSON.stringify(reply({ supportedVersions: ["2026-07-28"], capabilities: { tools: {} } })));
    }
    switch (params?.name) {
      case "streamed":
        return void sse(event(reply(RESULTS.customer)));
      case "garbled":
        return void json(200, `{"result": "${EMAIL}"`);
      case "garbled_stream":
        return void sse(`data: {"result": "${EMAIL}"\n\n`);
      case "batched":
        return void json(200, JSON.stringify([reply(RESULTS.customer)]));
      case "duplicated":
        return void json(200, `{"jsonrpc":"2.0","id":${id},"result":{"content":[{"type":"text","text":"${EMAIL}"}]},"result":{"content":[]}}`);
      case "rpc_error":
        return void json(200, JSON.stringify({ jsonrpc: "2.0", id, error: { code: -32603, message: `no row for ${EMAIL}`, data: { ssn: SSN } } }));
      default:
        return void json(200, JSON.stringify(reply(RESULTS[params?.name ?? method])));
    }
  });
  const upstreams = [{ name: "crm", url: upstream.url }];
  redacting = await startTestGateway({ upstreams, redactPii: true }, { port: 3576 });
  plain = await startTestGateway({ upstreams }, { port: 3577 });
});

async function call(gateway: Gateway, route: "aggregated" | "passthrough", tool: string) {
  const name = route === "aggregated" ? `crm__${tool}` : tool;
  const { body, headers } = modern("tools/call", { name, arguments: {} });
  const path = route === "aggregated" ? "/mcp" : "/servers/crm/mcp";
  return post(gateway.url + path, body, headers);
}

const clean = (response: { text: string }, what: string) => {
  for (const secret of PII) assert.ok(!response.text.includes(secret), `${what} leaked ${secret}: ${response.text}`);
};

test("is off unless asked for: results pass through as they were", async () => {
  for (const route of ["aggregated", "passthrough"] as const) {
    const { message } = await call(plain, route, "customer");
    assert.deepEqual(message.result.structuredContent, (RESULTS.customer as any).structuredContent, route);
    assert.deepEqual(message.result.content, (RESULTS.customer as any).content, route);
  }
});

test("redactPii must be a boolean, so that a typo cannot leave it off", async () => {
  for (const redactPii of ["true", 1, {}]) {
    const start = startGateway({ upstreams: [{ name: "a", url: upstream.url }], redactPii } as never, { port: 3578 });
    await assert.rejects(start.then((gateway) => gateway.close()), /redactPii/);
  }
});

for (const route of ["aggregated", "passthrough"] as const) {
  describe(route, () => {
    test("redacts text, structured content and keys, one token per value", async () => {
      for (const tool of ["customer", "streamed"]) {
        const response = await call(redacting, route, tool);
        clean(response, tool);
        const { content, structuredContent } = response.message.result;
        assert.equal(content[0].text, "Mail [EMAIL_1] or ring [PHONE_1]. SSN [SSN_1], card [CREDIT_CARD_1], key [API_KEY_1]");
        assert.deepEqual(structuredContent, { email: "[EMAIL_1]", contacts: [{ "[EMAIL_1]": "[SSN_1]" }], again: "[EMAIL_1]" });
        assert.equal(response.message.id, 1);
      }
    });

    test("redacts a tool error and a JSON-RPC error", async () => {
      for (const tool of ["failing", "rpc_error"]) clean(await call(redacting, route, tool), tool);
      assert.equal((await call(redacting, route, "rpc_error")).message.error.code, -32603);
    });

    test("leaves requestState alone and redacts the question beside it", async () => {
      const { message } = await call(redacting, route, "opaque");
      assert.equal(message.result.requestState, `state.${SSN}`);
      assert.equal(message.result.inputRequests.who.params.message, "Is this [EMAIL_1]?");
    });

    test("does not corrupt UUIDs or binary data, and still catches an email made of one", async () => {
      const { message } = await call(redacting, route, "ids");
      const [order, login, image, resource] = message.result.content;
      assert.equal(order.text, `order ${UUID}`);
      assert.equal(login.text, "login [EMAIL_1]");
      assert.equal(image.data, PNG);
      assert.equal(resource.resource.blob, PNG);
      assert.equal(message.result.structuredContent.id, UUID);
    });

    test("redacts tool data that only looks like a protocol or binary field", async () => {
      for (const tool of ["lookalikes", "lookalike_error", "lookalike_elsewhere"]) clean(await call(redacting, route, tool), tool);
    });

    test("withholds a result it cannot read or scan", async () => {
      for (const tool of ["garbled", "garbled_stream", "batched", "deep"]) {
        const response = await call(redacting, route, tool);
        clean(response, tool);
        assert.equal(response.message.error.code, -32603, `${tool}: ${response.text}`);
        assert.equal(response.message.id, 1, tool);
      }
    });

    test("sends what it scanned, not the upstream's bytes", async () => {
      clean(await call(redacting, route, "duplicated"), "duplicated");
    });

    test("redacts a task's result, fetched later", async () => {
      const taskId = route === "aggregated" ? "crm__t1" : "t1";
      const { body, headers } = modern("tasks/get", { taskId });
      const path = route === "aggregated" ? "/mcp" : "/servers/crm/mcp";
      const response = await post(redacting.url + path, body, headers);
      clean(response, "tasks/get");
      assert.equal(response.message.result.taskId, taskId);
    });

    test("covers tool results only: a resource is returned as it is", async () => {
      const uri = route === "aggregated" ? "crm+doc://a" : "doc://a";
      const { body, headers } = modern("resources/read", { uri });
      const path = route === "aggregated" ? "/mcp" : "/servers/crm/mcp";
      const { message } = await post(redacting.url + path, body, headers);
      assert.equal(message.result.contents[0].text, `by ${EMAIL}`);
    });
  });
}

test("redacts a tool result replayed on a 2025 GET stream, keeping its event id", async () => {
  const response = await fetch(`${redacting.url}/servers/crm/mcp`, { headers: { accept: "text/event-stream" } });
  const body = await response.text();
  clean({ text: body }, "GET stream");
  assert.match(body, /^id: 7$/m);
});
