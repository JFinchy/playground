import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, test } from "node:test";
import type { Server } from "node:http";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { createApp } from "../src/app.js";
import { loadCatalogue } from "../src/corpus.js";
import { buildRag } from "../src/rag.js";
import { listenInRange } from "./listen.js";
import { fakeCatalogueDb, fakeEmbedder, fakeRepo, tempDir } from "./helpers.js";

let http: Server;
let url: URL;

before(async () => {
  const rag = await buildRag({
    root: fakeRepo(),
    products: loadCatalogue(fakeCatalogueDb()),
    embedder: fakeEmbedder(),
    indexPath: join(tempDir(), "index.db"),
  });
  const listening = await listenInRange(createApp(rag));
  http = listening.server;
  url = new URL(`http://127.0.0.1:${listening.port}/mcp`);
});

after(() => {
  http.close();
});

for (const [era, mode] of [["legacy", "legacy"], ["modern", { pin: "2026-07-28" }]] as const) {
  test(`${era} client: search and resources`, async () => {
    const client = new Client({ name: "test", version: "0.0.0" }, { versionNegotiation: { mode } });
    await client.connect(new StreamableHTTPClientTransport(url));
    try {
      const { tools } = await client.listTools();
      assert.deepEqual(tools.map((t) => t.name), ["search"]);
      assert.equal(tools[0].annotations?.readOnlyHint, true);

      const result = await client.callTool({ name: "search", arguments: { query: "GraphQL port", limit: 2 } });
      const { passages, mode: used } = result.structuredContent as {
        mode: string;
        passages: { sourceId: string; uri: string; text: string; startLine: number }[];
      };
      assert.equal(used, "semantic");
      assert.equal(passages.length, 2);
      const ports = passages.find((p) => p.sourceId === "README.md#ports");
      assert.ok(ports);
      assert.match(ports.text, /3003/);
      const text = (result.content as { text: string }[])[0].text;
      assert.match(text, /README\.md#ports/);

      const { resources } = await client.listResources();
      const uris = resources.map((r) => r.uri);
      assert.ok(uris.includes("rag://docs/apps/web-x/README.md"), uris.join(" "));
      assert.ok(uris.includes("rag://catalogue/tech-gadget-1"));

      const doc = await client.readResource({ uri: ports.uri });
      assert.match((doc.contents[0] as { text: string }).text, /^# Shop[\s\S]*GraphQL listens on 3003/);
    } finally {
      await client.close();
    }
  });
}

test("a blank query is rejected", async () => {
  const client = new Client({ name: "test", version: "0.0.0" });
  await client.connect(new StreamableHTTPClientTransport(url));
  try {
    const result = await client.callTool({ name: "search", arguments: { query: "   " } });
    assert.equal(result.isError, true);
  } finally {
    await client.close();
  }
});

test("asking for products when none are loaded says so", async () => {
  const rag = await buildRag({
    root: fakeRepo(),
    products: [],
    embedder: fakeEmbedder(),
    indexPath: join(tempDir(), "index.db"),
  });
  const { server, port } = await listenInRange(createApp(rag));
  const client = new Client({ name: "test", version: "0.0.0" });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(`http://127.0.0.1:${port}/mcp`)));
    const result = await client.callTool({ name: "search", arguments: { query: "gadget", kind: "catalogue" } });
    assert.match((result.content as { text: string }[])[0].text, /No product catalogue is loaded/);
  } finally {
    await client.close();
    server.close();
  }
});

test("healthz reports what is indexed", async () => {
  const health = (await (await fetch(new URL("/healthz", url))).json()) as Record<string, unknown>;
  assert.deepEqual(
    { status: health.status, documents: health.documents, products: health.products, model: health.model },
    { status: "ok", documents: 4, products: 2, model: "fake-64" },
  );
});
