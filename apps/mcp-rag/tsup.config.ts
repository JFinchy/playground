import { defineConfig } from "tsup";

export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  clean: true,
  // tsup strips the "node:" prefix by default, and `node:sqlite` has no unprefixed form.
  removeNodeProtocol: false,
});
