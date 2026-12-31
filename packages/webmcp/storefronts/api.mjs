/** A stand-in for api-rest, so the real apps can run here without the server on 3001. */
import { createServer } from 'node:http'
import { PRODUCTS } from './products.mjs'

createServer((request, response) => {
  response.setHeader('access-control-allow-origin', request.headers.origin ?? '*')
  response.setHeader('access-control-allow-credentials', 'true')
  response.setHeader('access-control-allow-headers', 'content-type')
  // A target such as `//` is not a URL, and a throw here would end the server.
  const path = URL.parse(request.url, 'http://localhost')?.pathname
  if (path === undefined) return void response.writeHead(404).end()
  const found =
    path === '/products' ? PRODUCTS : PRODUCTS.find((product) => path === `/products/${product.id}`)
  if (request.method !== 'GET') response.writeHead(204).end()
  else if (!found) response.writeHead(404).end()
  else response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(found))
}).listen(Number(process.argv[2]))
