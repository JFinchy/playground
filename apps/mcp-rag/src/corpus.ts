import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chunkMarkdown, slugify, type Chunk } from "./chunk.js";

export interface Product {
  id: string;
  name: string;
  description: string;
  price: number;
  stock: number;
}

/** A whole source, readable as an MCP resource. */
export interface Document {
  id: string;
  uri: string;
  kind: "docs" | "catalogue";
  title: string;
  mimeType: string;
  text: string;
}

export interface Corpus {
  documents: Document[];
  chunks: Chunk[];
}

export function findRepoRoot(from = import.meta.dirname): string {
  let dir = from;
  for (;;) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) throw new Error(`No pnpm-workspace.yaml in any parent of ${from}`);
    dir = parent;
  }
}

function markdownUnder(dir: string): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "node_modules" ? [] : markdownUnder(path);
    return entry.name.endsWith(".md") ? [path] : [];
  });
}

/** README.md, ARCHITECTURE.md, docs/ and each app's README, as repo-relative paths. */
export function findDocPaths(root: string): string[] {
  const apps = join(root, "apps");
  const appReadmes = existsSync(apps)
    ? readdirSync(apps).map((app) => join(apps, app, "README.md"))
    : [];
  return [join(root, "README.md"), join(root, "ARCHITECTURE.md"), ...appReadmes, ...markdownUnder(join(root, "docs"))]
    .filter((path) => existsSync(path))
    .map((path) => relative(root, path).split(sep).join("/"))
    .sort();
}

/** Reads the Product table of the Prisma SQLite file, without needing a generated client. */
export function loadCatalogue(dbPath: string): Product[] {
  if (!existsSync(dbPath)) throw new Error(`Catalogue database not found: ${dbPath}`);
  const db = new DatabaseSync(dbPath, { readOnly: true });
  try {
    const rows = db.prepare("SELECT id, name, description, price, stock FROM Product").all();
    return (rows as unknown as Product[]).sort(
      (a, b) => a.name.localeCompare(b.name, "en", { numeric: true }) || a.id.localeCompare(b.id),
    );
  } finally {
    db.close();
  }
}

function productSources(products: Product[]): Corpus {
  const used = new Map<string, number>();
  const documents: Document[] = [];
  const chunks: Chunk[] = [];

  for (const product of products) {
    const base = slugify(product.name);
    const n = (used.get(base) ?? 0) + 1;
    used.set(base, n);
    const slug = n === 1 ? base : `${base}-${n}`;
    const uri = `rag://catalogue/${slug}`;
    const text = `${product.name}: $${product.price.toFixed(2)}, ${product.stock} in stock\n${product.description}`;

    documents.push({
      id: `catalogue/${slug}`,
      uri,
      kind: "catalogue",
      title: product.name,
      mimeType: "application/json",
      text: JSON.stringify(product, null, 2),
    });
    chunks.push({
      sourceId: `catalogue#${slug}`,
      uri,
      path: `catalogue/${slug}`,
      kind: "catalogue",
      headings: ["Product catalogue", product.name],
      text,
    });
  }

  return { documents, chunks };
}

export function loadCorpus({
  root,
  products,
  exclude = [],
}: {
  root: string;
  products: Product[];
  exclude?: string[];
}): Corpus {
  const docs = findDocPaths(root)
    .filter((path) => !exclude.includes(path))
    .map((path) => ({ path, text: readFileSync(join(root, path), "utf8") }));
  const catalogue = productSources(products);

  return {
    documents: [
      ...docs.map(
        ({ path, text }): Document => ({
          id: path,
          uri: `rag://docs/${path}`,
          kind: "docs",
          title: path,
          mimeType: "text/markdown",
          text,
        }),
      ),
      ...catalogue.documents,
    ],
    chunks: [...docs.flatMap(({ path, text }) => chunkMarkdown(path, text)), ...catalogue.chunks],
  };
}
