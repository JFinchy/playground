/** The catalogue the storefront tests run against, however an app gets hold of it. */
export const PRODUCTS = [
  { id: 'b2222222-0000-4000-8000-000000000001', name: 'Wireless Headphones', price: 99, description: 'Over-ear, noise cancelling.', stock: 12 },
  { id: 'b2222222-0000-4000-8000-000000000002', name: 'Mechanical Keyboard', price: 149, description: 'Tactile switches.', stock: 4 },
].map((product) => ({ ...product, image: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }))
