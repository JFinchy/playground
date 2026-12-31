import { createApp } from "./app.js";
import { indexPath, liveCatalogue, modelCacheDir, root } from "./config.js";
import { transformersEmbedder } from "./embed.js";
import { listen } from "./listen.js";
import { assertPortFree } from "./port.js";
import { buildRag } from "./rag.js";

const port = Number(process.env.PORT ?? 3010);
// Loopback only unless asked: this serves a working tree, not a public site.
const host = process.env.HOST ?? "127.0.0.1";

const cannotListen = (error: Error): never => {
  console.error(`Cannot listen on ${host}:${port}: ${error.message}`);
  process.exit(1);
};
// Before the indexing, which is slow; listen() looks again.
await assertPortFree(host, port).catch(cannotListen);

const embedder = transformersEmbedder(modelCacheDir);
console.log("Indexing. The first run downloads the embedding model (about 35 MB).");
const rag = await buildRag({ root, products: liveCatalogue(), embedder, indexPath });
// Load the model now, so a fully cached index does not leave it to the first query.
await embedder.embedQuery("warm up");

await listen(createApp(rag), host, port).catch(cannotListen);
const { documents, products, chunks } = rag.stats;
console.log(`mcp-rag  http://${host}:${port}/mcp  (${documents} documents, ${products} products, ${chunks} passages)`);
