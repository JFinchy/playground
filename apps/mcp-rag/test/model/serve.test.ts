// End to end: the built server, the real model, both protocol eras. Needs `pnpm build` and the
// model. Run with `pnpm test:model`.
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:net";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { modelCacheDir } from "../../src/config.js";
import { fakeCatalogueDb, tempDir } from "../helpers.js";

let child: ChildProcess;
let base: string;
let log = "";

async function freePort(): Promise<number> {
  for (let port = 3400; port <= 3449; port++) {
    const probe = createServer();
    const free = await new Promise<boolean>((resolve) => {
      probe.once("error", () => resolve(false));
      probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
    });
    if (free) return port;
  }
  throw new Error("No free port in 3400-3449");
}

before(async () => {
  const port = await freePort();
  base = `http://127.0.0.1:${port}`;
  child = spawn(process.execPath, [join(import.meta.dirname, "../../dist/index.js")], {
    env: {
      ...process.env,
      PORT: String(port),
      CATALOGUE_DB: fakeCatalogueDb(["Tech Gadget 1", "Tech Gadget 2", "Tech Gadget 3"]),
      RAG_INDEX: join(tempDir(), "index.db"),
      MODEL_CACHE_DIR: modelCacheDir,
    },
  });
  child.stdout!.on("data", (d) => (log += d));
  child.stderr!.on("data", (d) => (log += d));

  const deadline = Date.now() + 240_000;
  while (Date.now() < deadline && child.exitCode === null) {
    if (log.includes("/mcp  (")) return;
    await new Promise((resolve) => setTimeout(resolve, 200));
  }
  throw new Error(`Server did not start:\n${log}`);
}, { timeout: 250_000 });

after(async () => {
  if (child.exitCode === null) {
    child.kill();
    await once(child, "exit");
  }
});

for (const [era, mode] of [["legacy", "legacy"], ["modern", { pin: "2026-07-28" }]] as const) {
  test(`${era} client searches docs and catalogue`, async () => {
    const client = new Client({ name: "serve-test", version: "0.0.0" }, { versionNegotiation: { mode } });
    await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`)));
    try {
      assert.equal(client.getProtocolEra(), era);
      const search = async (args: Record<string, unknown>) => {
        const result = await client.callTool({ name: "search", arguments: args });
        return (result.structuredContent as { passages: { sourceId: string; uri: string }[] }).passages;
      };

      const docs = await search({ query: "Which port does the GraphQL server listen on?" });
      assert.equal(docs.length, 5);
      assert.ok(docs.some((p) => p.sourceId === "README.md#apps--ports"), docs.map((p) => p.sourceId).join(" "));

      const [gadget] = await search({ query: "Tech Gadget 2", mode: "keyword", kind: "catalogue", limit: 1 });
      assert.equal(gadget.sourceId, "catalogue#tech-gadget-2");
      const resource = await client.readResource({ uri: gadget.uri });
      assert.match((resource.contents[0] as { text: string }).text, /"name": "Tech Gadget 2"/);
    } finally {
      await client.close();
    }
  });
}
