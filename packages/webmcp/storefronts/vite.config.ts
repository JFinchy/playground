/*
 * Runs one of the real apps, unchanged on disk, with its API address pointed at the stand-in.
 * Started with the app's directory as the working directory.
 */
import { basename } from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadConfigFromFile, mergeConfig, type Plugin } from 'vite'

const here = (path: string) => fileURLToPath(new URL(path, import.meta.url))

const redirectApi: Plugin = {
  name: 'webmcp-redirect-api',
  enforce: 'pre',
  transform: (code) => (code.includes('localhost:3001') ? code.replaceAll('localhost:3001', 'localhost:3960') : null),
}

export default defineConfig(async (env) => {
  const app = await loadConfigFromFile(env, 'vite.config.ts', process.cwd())
  return mergeConfig(app?.config ?? {}, {
    plugins: [redirectApi],
    cacheDir: here(`../test-results/vite-${basename(process.cwd())}`),
    // Read no .env files.
    envDir: here('.'),
  })
})
