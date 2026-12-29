/**
 * What each cart store costs on its own: the strategy module plus its library,
 * minified and gzipped, with React and TanStack Query (both already in the app)
 * left out. The app's chunk sizes understate a library that something else
 * already pulls in (Recharts brings Redux Toolkit).
 *
 *   pnpm --filter web-react store-sizes
 */
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { build } from "vite";

const stores = fileURLToPath(new URL("../src/cart/strategies/", import.meta.url));
const FILES = {
  context: "context.tsx", zustand: "zustand.ts", query: "query.ts", external: "external.ts",
  xstate: "xstate.ts", jotai: "jotai.ts", redux: "redux.tsx", mobx: "mobx.ts",
  valtio: "valtio.ts", signals: "signals.ts",
};

/** Lines that are neither blank nor comment. */
const codeLines = (source) =>
  source.replace(/\/\*[\s\S]*?\*\//g, "").split("\n").filter((l) => l.trim() && !l.trim().startsWith("//")).length;

console.log("| store | KB gzip (store + library) | lines |\n|---|---|---|");
for (const [name, file] of Object.entries(FILES)) {
  const output = await build({
    configFile: false,
    logLevel: "silent",
    define: { "process.env.NODE_ENV": '"production"' },
    build: {
      write: false,
      modulePreload: false,
      rollupOptions: {
        input: stores + file,
        preserveEntrySignatures: "strict",
        external: [/^react(\/|$)/, /^react-dom(\/|$)/, "@tanstack/react-query", /lib\/query-client$/],
      },
    },
  });
  const code = [output].flat()[0].output.filter((o) => o.type === "chunk").map((o) => o.code).join("\n");
  const source = await readFile(stores + file, "utf8");
  console.log(`| ${name} | ${(gzipSync(code).length / 1024).toFixed(1)} | ${codeLines(source)} |`);
}
