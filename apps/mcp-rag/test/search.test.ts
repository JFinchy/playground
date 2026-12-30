import assert from "node:assert/strict";
import { statSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";
import { chunkMarkdown } from "../src/chunk.js";
import { createSearcher } from "../src/search.js";
import { embedWithCache } from "../src/store.js";
import { fakeEmbedder, tempDir } from "./helpers.js";

const chunks = [
  ...chunkMarkdown("a.md", "## Ports\n\nThe GraphQL server listens on port 3003.\n"),
  ...chunkMarkdown("b.md", "## Timer\n\nThe checkout timer counts down.\n\nThe timer then empties the cart.\n", {
    maxChars: 40,
  }),
  ...chunkMarkdown("c.md", "## Styles\n\nTailwind compiles at build time.\n"),
];

async function searcher() {
  const embedder = fakeEmbedder();
  const vectors = await embedWithCache(join(tempDir(), "index.db"), embedder, chunks);
  return createSearcher(chunks, vectors, embedder);
}

for (const mode of ["semantic", "keyword"] as const) {
  test(`${mode} search ranks the matching section first`, async () => {
    const hits = await (await searcher()).search("which port does GraphQL listen on", { mode, limit: 2 });
    assert.equal(hits[0].sourceId, "a.md#ports");
    assert.equal(hits[0].uri, "rag://docs/a.md");
    assert.ok(hits[0].score > 0);
  });

  test(`${mode} search returns each section once, with its best passage`, async () => {
    const hits = await (await searcher()).search("timer empties the cart", { mode, limit: 3 });
    assert.equal(hits.filter((h) => h.sourceId === "b.md#timer").length, 1);
    assert.match(hits[0].text, /empties the cart/);
  });
}

test("keyword search returns nothing when no term matches", async () => {
  const hits = await (await searcher()).search("zzzz", { mode: "keyword", limit: 3 });
  assert.deepEqual(hits, []);
});

test("the stopped keyword baseline ignores filler words and plurals", async () => {
  const s = await searcher();
  assert.deepEqual(await s.search("what is the", { mode: "keyword-stopped", limit: 3 }), []);
  assert.notDeepEqual(await s.search("what is the", { mode: "keyword", limit: 3 }), []);
  assert.deepEqual(await s.search("timers", { mode: "keyword", limit: 3 }), []);
  const [hit] = await s.search("timers", { mode: "keyword-stopped", limit: 3 });
  assert.equal(hit.sourceId, "b.md#timer");
});

test("results can be limited to one kind of source", async () => {
  const hits = await (await searcher()).search("port", { mode: "semantic", limit: 3, kind: "catalogue" });
  assert.deepEqual(hits, []);
});

test("embeddings are cached in SQLite and only new text is embedded", async () => {
  const db = join(tempDir(), "nested", "index.db");
  const embedder = fakeEmbedder();
  const first = await embedWithCache(db, embedder, chunks);
  assert.equal(embedder.embedded, chunks.length);
  assert.ok(statSync(db).size > 0);

  const extra = chunkMarkdown("d.md", "## New\n\nSomething new.\n");
  const second = await embedWithCache(db, embedder, [...chunks, ...extra]);
  assert.equal(embedder.embedded, chunks.length + 1);
  assert.deepEqual(second[0], first[0]);
});

test("a different model does not reuse another model's vectors", async () => {
  const db = join(tempDir(), "index.db");
  await embedWithCache(db, fakeEmbedder(), chunks);
  const other = { ...fakeEmbedder(), id: "other", embedded: 0 };
  await embedWithCache(db, other, chunks);
  assert.equal(other.embedded, chunks.length);
});
