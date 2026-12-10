import type { Product } from '@techstore/types';
import type { PageLoad } from './$types';

// Same source as the home page and every other frontend: api-rest on :3001.
export const load: PageLoad = async ({ params, fetch }) => {
  const res = await fetch(`http://localhost:3001/products/${params.id}`);
  const product: Product | null = res.ok ? await res.json() : null;
  return { product };
};
