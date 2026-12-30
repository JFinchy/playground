import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Embedder } from "../src/embed.js";

/** A stand-in for the model: a normalised bag of hashed words. No download, fully repeatable. */
export function fakeEmbedder(): Embedder & { embedded: number } {
  const embed = (text: string): Float32Array => {
    const v = new Float32Array(64);
    for (const word of text.toLowerCase().match(/[a-z0-9]+/g) ?? []) {
      let h = 0;
      for (const c of word) h = (h * 31 + c.charCodeAt(0)) >>> 0;
      v[h % v.length] += 1;
    }
    const norm = Math.hypot(...v) || 1;
    return v.map((x) => x / norm);
  };
  return {
    id: "fake-64",
    embedded: 0,
    async embedDocuments(texts) {
      this.embedded += texts.length;
      return texts.map(embed);
    },
    async embedQuery(query) {
      return embed(query);
    },
  };
}

export function tempDir(): string {
  return mkdtempSync(join(tmpdir(), "mcp-rag-"));
}

/** A miniature repo with the same layout as the real one. */
export function fakeRepo(): string {
  const root = tempDir();
  const files: Record<string, string> = {
    "README.md": "# Shop\n\nA demo shop.\n\n## Ports\n\nGraphQL listens on 3003.\n",
    "ARCHITECTURE.md": "# Map\n\nKeep noEmit on.\n",
    "DECISIONS.md": "# Decisions\n\nNot part of the corpus.\n",
    "docs/ROADMAP.md": "# Roadmap\n\n## Later\n\nBuild a gRPC API.\n",
    "apps/web-x/README.md": "# web-x\n\nA canvas storefront.\n",
    "apps/web-x/node_modules/dep/README.md": "# dep\n\nMust be ignored.\n",
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
}

export function fakeCatalogueDb(names = ["Tech Gadget 1", "Tech Gadget 2"]): string {
  const path = join(tempDir(), "dev.db");
  const db = new DatabaseSync(path);
  db.exec("CREATE TABLE Product (id TEXT PRIMARY KEY, name TEXT, description TEXT, price REAL, stock INTEGER)");
  const insert = db.prepare("INSERT INTO Product VALUES (?, ?, ?, ?, ?)");
  names.forEach((name, i) => insert.run(`id-${i}`, name, `${name} is a gadget.`, 10 + i, 5 + i));
  db.close();
  return path;
}
