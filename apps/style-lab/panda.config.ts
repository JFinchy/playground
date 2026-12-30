import { defineConfig } from "@pandacss/dev";

export default defineConfig({
  // Utilities and conditions only: the spec's raw values need no token theme.
  presets: ["@pandacss/preset-base"],
  preflight: false,
  strictTokens: false,
  include: ["./src/engines/panda/styles.ts"],
  outdir: "styled-system",
});
