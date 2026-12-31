import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: "esm",
  target: "node24",
  clean: true,
  // @techstore/types is TypeScript source with extensionless imports, which
  // plain `node` cannot load, so it is bundled. @techstore/db stays external:
  // it is one file Node 24 can run, and it owns the @prisma/client dependency.
  noExternal: ["@techstore/types"],
});
