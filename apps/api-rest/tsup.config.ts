import { defineConfig } from "tsup";

export default defineConfig({
  // A workspace package shipped as TypeScript source: left external, the built
  // server cannot load it (its relative imports have no file extensions).
  noExternal: ["@techstore/types"],
});
