import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { indexText, type Chunk } from "./chunk.js";
import type { Embedder } from "./embed.js";

/**
 * The index on disk: one vector per distinct passage, keyed by model and text. Chunks are
 * always rebuilt from the live files, so there is nothing to go stale; only text the model
 * has not seen is embedded. Returns the vectors in the order of `chunks`.
 */
export async function embedWithCache(
  dbPath: string,
  embedder: Embedder,
  chunks: Chunk[],
  { prune = false } = {},
): Promise<Float32Array[]> {
  mkdirSync(dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  try {
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec(
      "CREATE TABLE IF NOT EXISTS embeddings " +
        "(key TEXT PRIMARY KEY, model TEXT NOT NULL, source_id TEXT NOT NULL, text TEXT NOT NULL, vector BLOB NOT NULL)",
    );

    const entries = chunks.map((chunk) => {
      const text = indexText(chunk);
      const key = createHash("sha256").update(`${embedder.id}\0${text}`).digest("hex");
      return { key, text, sourceId: chunk.sourceId };
    });

    const select = db.prepare("SELECT vector FROM embeddings WHERE key = ?");
    const vectors = new Map<string, Float32Array>();
    for (const { key } of entries) {
      const row = select.get(key) as { vector: Uint8Array } | undefined;
      // Copy before viewing as floats: the blob may not sit on a 4-byte boundary.
      if (row) vectors.set(key, new Float32Array(new Uint8Array(row.vector).buffer));
    }

    const missing = [...new Map(entries.filter((e) => !vectors.has(e.key)).map((e) => [e.key, e])).values()];
    if (missing.length) {
      const fresh = await embedder.embedDocuments(missing.map((e) => e.text));
      const insert = db.prepare(
        "INSERT OR REPLACE INTO embeddings (key, model, source_id, text, vector) VALUES (?, ?, ?, ?, ?)",
      );
      db.exec("BEGIN");
      missing.forEach(({ key, text, sourceId }, i) => {
        const v = fresh[i];
        insert.run(key, embedder.id, sourceId, text, new Uint8Array(v.buffer, v.byteOffset, v.byteLength));
        vectors.set(key, v);
      });
      db.exec("COMMIT");
    }

    if (prune) {
      const wanted = new Set(entries.map((e) => e.key));
      const remove = db.prepare("DELETE FROM embeddings WHERE key = ?");
      for (const { key } of db.prepare("SELECT key FROM embeddings").all() as { key: string }[]) {
        if (!wanted.has(key)) remove.run(key);
      }
    }

    return entries.map((e) => vectors.get(e.key)!);
  } finally {
    db.close();
  }
}
