import assert from "node:assert/strict";
import type { ClientOptions } from "@modelcontextprotocol/client";
import { eventually, okText, sleep, type Check } from "./harness.js";

const check = (id: string, capability: string, run: Check["run"], proxy?: string): Check => ({
  id: `legacy.${id}`,
  server: "legacy",
  capability,
  run,
  proxy,
});

const REVERSE =
  "Server-to-client requests need a stateful session on both sides and a relay for the reverse direction. A stateless 2026-07-28 gateway cannot do this without translating to input_required, which the 2025 client here does not speak.";

const ROOTS: ClientOptions = { capabilities: { roots: { listChanged: true } } };

export const legacyChecks: Check[] = [
  check(
    "handshake",
    "2025-era initialize and session",
    async (t) => {
      const client = await t.connect();
      assert.equal(client.getProtocolEra(), "legacy");
      assert.ok(client.getServerCapabilities()?.logging, "no logging capability");
    },
    "The gateway has to speak initialize downstream and keep an Mcp-Session-Id per client.",
  ),
  check(
    "roots",
    "roots/list (deprecated)",
    async (t) => {
      const client = await t.connect(ROOTS, (c) =>
        c.setRequestHandler("roots/list", () => ({ roots: [{ uri: "file:///work/alpha", name: "alpha" }] })),
      );
      assert.equal(okText(await client.callTool({ name: "list_client_roots", arguments: {} })), "file:///work/alpha");
    },
    REVERSE,
  ),
  check(
    "roots-changed",
    "notifications/roots/list_changed (deprecated)",
    async (t) => {
      const client = await t.connect(ROOTS);
      const changes = async () => Number(okText(await client.callTool({ name: "roots_change_count", arguments: {} })));
      const before = await changes();
      await client.sendRootsListChanged();
      await eventually(async () => ((await changes()) === before + 1 ? true : undefined), "the server counted the change");
    },
    "Client-to-server notifications must be forwarded on the matching upstream session.",
  ),
  check(
    "sampling",
    "sampling/createMessage (deprecated)",
    async (t) => {
      const client = await t.connect({ capabilities: { sampling: {} } }, (c) =>
        c.setRequestHandler("sampling/createMessage", (request) => ({
          model: "conformance-model",
          role: "assistant",
          content: { type: "text", text: `sampled: ${JSON.stringify(request.params.messages[0]?.content)}` },
        })),
      );
      const text = okText(await client.callTool({ name: "ask_model", arguments: { prompt: "ping" } }));
      assert.match(text, /^conformance-model: sampled: .*ping/);
    },
    REVERSE,
  ),
  check(
    "logging",
    "logging/setLevel and notifications/message (deprecated)",
    async (t) => {
      const levels: string[] = [];
      const client = await t.connect({}, (c) =>
        c.setNotificationHandler("notifications/message", (n) => void levels.push(n.params.level)),
      );
      await client.setLoggingLevel("warning");
      okText(await client.callTool({ name: "make_noise", arguments: {} }));
      await eventually(() => (levels.includes("error") ? true : undefined), "an error log message");
      await sleep(50);
      assert.deepEqual(levels, ["warning", "error"]);
    },
    "The level is session state: a gateway sharing one upstream session between clients applies one client's level to all.",
  ),
];
