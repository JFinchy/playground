/**
 * For a page with no bundler to import this package (Leptos, Phoenix): build it with
 * `pnpm --filter @techstore/webmcp build:auto` and load `dist/auto/webmcp.global.js`.
 */
import { registerStorefrontTools } from './register'

void registerStorefrontTools()
