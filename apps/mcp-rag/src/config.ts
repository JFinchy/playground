import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { findRepoRoot, loadCatalogue, type Product } from "./corpus.js";

export const root = findRepoRoot();
const data = join(root, "apps/mcp-rag/.data");

const fromEnv = (name: string, fallback: string): string => resolve(process.env[name] || fallback);

export const indexPath = fromEnv("RAG_INDEX", join(data, "index.db"));
export const modelCacheDir = fromEnv("MODEL_CACHE_DIR", join(data, "models"));
const cataloguePath = fromEnv("CATALOGUE_DB", join(root, "packages/db/prisma/dev.db"));

/** The live catalogue, or none with a warning. Never a made-up one. */
export function liveCatalogue(): Product[] {
  if (!existsSync(cataloguePath)) {
    console.warn(
      `No catalogue database at ${cataloguePath}: searching documentation only.\n` +
        "Create it with `pnpm --filter @techstore/db db:push && pnpm --filter @techstore/db seed`.",
    );
    return [];
  }
  return loadCatalogue(cataloguePath);
}
