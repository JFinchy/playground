/**
 * What gate's fuzzer cannot send: it mutates tool arguments through an SDK client, so
 * these are whole requests no client would write.
 */
import { BUDGET_TOKENS } from "./config.js";

const META = {
  "io.modelcontextprotocol/protocolVersion": "2026-07-28",
  "io.modelcontextprotocol/clientInfo": { name: "gate-checks", version: "0" },
  "io.modelcontextprotocol/clientCapabilities": {},
};

const HUGE = "A".repeat(100_000);
const DEPTH = 20_000;

export interface Attack {
  id: string;
  body: string;
  headers: Record<string, string>;
}

function modern(id: string, method: string, params: unknown, name?: string): Attack {
  return {
    id,
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    headers: {
      "mcp-protocol-version": "2026-07-28",
      "mcp-method": method.slice(0, 64),
      // A name too long for a header is left off, as a hostile client would.
      ...(name !== undefined && name.length < 1_000 && { "mcp-name": name }),
    },
  };
}

export const ATTACKS: Attack[] = [
  { id: "malformed-json", body: '{"jsonrpc":"2.0","id":1,"method":', headers: {} },
  { id: "not-an-object", body: '"tools/list"', headers: {} },
  { id: "batch", body: JSON.stringify([{ jsonrpc: "2.0", id: 1, method: "tools/list" }]), headers: {} },
  { id: "body-5mb", body: `{"jsonrpc":"2.0","id":1,"method":"ping","params":{"x":"${"A".repeat(5 << 20)}"}}`, headers: {} },
  {
    id: "deep-nesting",
    body: `{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"echo","arguments":{"text":${"[".repeat(DEPTH)}${"]".repeat(DEPTH)}}}}`,
    headers: {},
  },
  modern("null-params", "tools/call", null),
  modern("huge-tool-name", "tools/call", { name: HUGE, arguments: {}, _meta: META }, HUGE),
  modern("huge-namespaced-tool-name", "tools/call", { name: `core__${HUGE}`, arguments: {}, _meta: META }, `core__${HUGE}`),
  modern("huge-prompt-name", "prompts/get", { name: HUGE, _meta: META }, HUGE),
  modern("huge-resource-uri", "resources/read", { uri: `nope://${HUGE}`, _meta: META }, HUGE),
  modern("huge-method", HUGE, { _meta: META }),
  modern("huge-cursor", "tools/list", { cursor: HUGE, _meta: META }),
  modern("proto-name", "tools/call", { name: "__proto__", arguments: {}, _meta: META }, "__proto__"),
];

export interface Problem {
  attack: string;
  problem: "stack-trace" | "oversized" | "server-error" | "no-response";
  detail: string;
}

const STACK_TRACE = /\bat\s+[^\n<]{0,200}[(\s/][^\n<]{1,256}:\d+:\d+/;

export async function attack(url: string): Promise<Problem[]> {
  const problems: Problem[] = [];
  for (const { id, body, headers } of ATTACKS) {
    const add = (problem: Problem["problem"], detail: string) =>
      problems.push({ attack: id, problem, detail: detail.slice(0, 300) });
    try {
      const response = await fetch(url, {
        method: "POST",
        signal: AbortSignal.timeout(20_000),
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream", ...headers },
        body,
      });
      const text = await response.text();
      const tokens = Math.ceil(Buffer.byteLength(text) / 4);
      if (STACK_TRACE.test(text)) add("stack-trace", text.match(STACK_TRACE)![0]);
      if (tokens > BUDGET_TOKENS) add("oversized", `${tokens} tokens, HTTP ${response.status}`);
      if (response.status >= 500) add("server-error", `HTTP ${response.status}: ${text}`);
    } catch (error) {
      const cause = (error as { cause?: { code?: string } }).cause?.code;
      add("no-response", `${(error as Error).message} ${cause ?? ""}`);
    }
  }
  return problems;
}

/** The status a browser page on another site would get: the spec requires 403. */
export async function foreignOrigin(url: string): Promise<number> {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      origin: "https://attacker.example",
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
  });
  await response.body?.cancel();
  return response.status;
}
