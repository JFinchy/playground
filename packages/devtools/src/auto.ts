/**
 * Script-tag entry for apps without a JS bundler (web-leptos):
 *   <script src="/auto.global.js" data-framework="leptos"></script>
 * Built to dist/auto.global.js as an IIFE by `pnpm --filter @techstore/devtools build`.
 */
import { initDevtools } from "./index";

const framework = document.currentScript?.dataset.framework ?? "unknown";
initDevtools(framework);
