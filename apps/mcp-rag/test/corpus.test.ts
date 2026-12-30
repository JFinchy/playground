import assert from "node:assert/strict";
import { test } from "node:test";
import { loadCatalogue, loadCorpus } from "../src/corpus.js";
import { fakeCatalogueDb, fakeRepo } from "./helpers.js";

test("the corpus is README, ARCHITECTURE, docs/ and app READMEs, and nothing else", () => {
  const { documents } = loadCorpus({ root: fakeRepo(), products: [] });
  assert.deepEqual(documents.map((d) => d.id), [
    "ARCHITECTURE.md",
    "README.md",
    "apps/web-x/README.md",
    "docs/ROADMAP.md",
  ]);
  assert.equal(documents[1].uri, "rag://docs/README.md");
});

test("documents can be excluded", () => {
  const { documents } = loadCorpus({ root: fakeRepo(), products: [], exclude: ["apps/web-x/README.md"] });
  assert.ok(!documents.some((d) => d.id === "apps/web-x/README.md"));
});

test("products are read from the SQLite file, one passage each", () => {
  const products = loadCatalogue(fakeCatalogueDb());
  assert.equal(products.length, 2);
  const { documents, chunks } = loadCorpus({ root: fakeRepo(), products });
  const gadget = chunks.find((c) => c.sourceId === "catalogue#tech-gadget-2");
  assert.ok(gadget);
  assert.equal(gadget.kind, "catalogue");
  assert.match(gadget.text, /Tech Gadget 2.*\$11\.00.*6 in stock[\s\S]*is a gadget/);
  assert.ok(documents.some((d) => d.uri === "rag://catalogue/tech-gadget-2"));
});

test("products sharing a name keep separate ids", () => {
  const products = loadCatalogue(fakeCatalogueDb(["Same", "Same"]));
  const { chunks } = loadCorpus({ root: fakeRepo(), products });
  const ids = chunks.filter((c) => c.kind === "catalogue").map((c) => c.sourceId);
  assert.equal(new Set(ids).size, 2);
});

test("a missing database is an error, not an empty catalogue", () => {
  assert.throws(() => loadCatalogue("/nonexistent/dev.db"), /dev\.db/);
});
