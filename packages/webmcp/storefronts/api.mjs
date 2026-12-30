/** A stand-in for api-rest, so the real apps can run here without the server on 3001. */
import { createServer } from 'node:http'

const PRODUCTS = [
  { id: 'b2222222-0000-4000-8000-000000000001', name: 'Wireless Headphones', price: 99, description: 'Over-ear, noise cancelling.', stock: 12 },
  { id: 'b2222222-0000-4000-8000-000000000002', name: 'Mechanical Keyboard', price: 149, description: 'Tactile switches.', stock: 4 },
].map((product) => ({ ...product, image: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }))

createServer((request, response) => {
  response.setHeader('access-control-allow-origin', request.headers.origin ?? '*')
  response.setHeader('access-control-allow-credentials', 'true')
  response.setHeader('access-control-allow-headers', 'content-type')
  const path = new URL(request.url, 'http://localhost').pathname
  const found =
    path === '/products' ? PRODUCTS : PRODUCTS.find((product) => path === `/products/${product.id}`)
  if (request.method !== 'GET') response.writeHead(204).end()
  else if (!found) response.writeHead(404).end()
  else response.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(found))
}).listen(Number(process.argv[2]))
