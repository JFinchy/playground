import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// MCP Apps render inside a sandboxed iframe under a deny-by-default CSP, so the
// UI is bundled to a single self-contained HTML file rather than served as
// separate JS/CSS assets.
export default defineConfig({
  root: "ui",
  plugins: [viteSingleFile()],
  build: {
    outDir: "../dist-ui",
    emptyOutDir: true,
  },
});
