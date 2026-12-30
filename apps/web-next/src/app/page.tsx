import { scaleProducts, type Product } from '@techstore/types';
import { ProductCard } from '../components/ProductCard';

async function getProducts(): Promise<Product[]> {
  const res = await fetch(`${process.env.API_URL ?? 'http://localhost:3001'}/products`, { cache: 'no-store' });
  if (!res.ok) {
    // This will activate the closest `error.js` Error Boundary
    throw new Error('Failed to fetch products');
  }
  return res.json();
}

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ count?: string | string[] }>;
}) {
  const params = await searchParams;
  const count = Array.isArray(params.count) ? params.count[0] : params.count;
  const products = scaleProducts(await getProducts(), count);

  return (
    <div className="flex-1">
      <h2 className="sr-only">Products</h2>
      <div className="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
        {products.map((product, index) => (
          <ProductCard key={`${product.id}-${index}`} product={product} />
        ))}
      </div>
    </div>
  );
}