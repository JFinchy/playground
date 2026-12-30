/** Embeds anything new and drops vectors for text that no longer exists. Needs the model. */
import { indexPath, liveCatalogue, modelCacheDir, root } from "../src/config.js";
import { transformersEmbedder } from "../src/embed.js";
import { buildRag } from "../src/rag.js";

const started = performance.now();
const { stats } = await buildRag({
  root,
  products: liveCatalogue(),
  embedder: transformersEmbedder(modelCacheDir),
  indexPath,
  prune: true,
});
const seconds = ((performance.now() - started) / 1000).toFixed(1);
console.log(
  `${stats.documents} documents and ${stats.products} products in ${stats.chunks} passages, ` +
    `indexed to ${indexPath} in ${seconds}s`,
);
