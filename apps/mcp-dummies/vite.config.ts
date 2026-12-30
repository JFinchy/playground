import { defineConfig } from "vite";
import { viteSingleFile } from "vite-plugin-singlefile";

// MCP Apps views run in a sandboxed iframe under a deny-by-default CSP, so the
// view is one self-contained HTML file.
export default defineConfig({
  root: "ui",
  plugins: [viteSingleFile()],
  // Inside dist/ so that turbo's `dist/**` output caching restores it too.
  build: { outDir: "../dist/ui", emptyOutDir: true },
});
