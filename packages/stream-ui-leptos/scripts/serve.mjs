// A static server for the built harness: `node scripts/serve.mjs <dir> <port>`.
import { readFile } from 'node:fs/promises'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'

const [dir = 'dist', port = '3660'] = process.argv.slice(2)
const root = resolve(dir)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm', '.css': 'text/css' }

createServer(async (request, response) => {
  try {
    // Throws on a target such as `//`, so it belongs inside the `try`.
    const { pathname } = new URL(request.url ?? '/', 'http://localhost')
    const file = join(root, pathname === '/' ? 'index.html' : pathname)
    if (!file.startsWith(root + sep)) throw new Error('outside the root')
    const body = await readFile(file)
    response.writeHead(200, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(body)
  } catch {
    response.writeHead(404).end()
  }
}).listen(Number(port), '127.0.0.1')
