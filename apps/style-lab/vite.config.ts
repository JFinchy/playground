import react from "@vitejs/plugin-react";
import type { AcceptedPlugin } from "postcss";
import { fileURLToPath } from "node:url";
import { defineConfig, type PluginOption } from "vite";
import engines from "./engines.json";

/** Tailwind 4's browser floor, for every engine, so none ships fallbacks the others skip. */
const CSS_TARGETS = ["chrome111", "safari16.4", "firefox128"];

/**
 * `ENGINE=panda vite build` builds one engine. Only that engine's tooling is
 * imported, so build times are its own.
 */
export default defineConfig(async () => {
  const engine = process.env.ENGINE ?? "tailwind";
  if (!engines.includes(engine)) throw new Error(`Unknown ENGINE ${engine}. Known: ${engines.join(", ")}`);

  const plugins: PluginOption[] = [];
  const postcss: AcceptedPlugin[] = [];
  if (engine === "tailwind") postcss.push((await import("@tailwindcss/postcss")).default());
  if (engine === "panda") postcss.push((await import("@pandacss/dev/postcss")).default());
  if (engine === "vanilla-extract") {
    plugins.push((await import("@vanilla-extract/vite-plugin")).vanillaExtractPlugin());
  }
  if (engine === "stylex") {
    // StyleX runs its own Lightning CSS pass, on browserslist's defaults.
    const targets = { chrome: 111 << 16, safari: (16 << 16) | (4 << 8), firefox: 128 << 16 };
    plugins.push((await import("@stylexjs/unplugin")).default.vite({ lightningcssOptions: { targets } }));
  }
  // Reads uno.config.ts.
  if (engine === "unocss") plugins.push((await import("unocss/vite")).default());

  return {
    plugins: [...plugins, react()],
    css: { postcss: { plugins: postcss } },
    resolve: { alias: { "@engine": fileURLToPath(new URL(`./src/engines/${engine}/index.ts`, import.meta.url)) } },
    build: { outDir: `dist/${engine}`, cssTarget: CSS_TARGETS, modulePreload: { polyfill: false } },
    server: { port: 4009, strictPort: true },
  };
});
