import { AddToCartButton } from "@/components/AddToCartButton";
import { Product } from "@techstore/types";
import Link from "next/link";

// Server Component: fetched on the server from api-rest, like the home page.
async function getProduct(id: string): Promise<Product | null> {
  const res = await fetch(`${process.env.API_URL ?? "http://localhost:3001"}/products/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error("Failed to fetch product");
  return res.json();
}

// Same markup as web-react's ProductDetail (checked by `pnpm parity`).
export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const product = await getProduct(id);

  if (!product) return <div className="p-8 text-center text-red-500">Product not found</div>;

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
      <div className="p-6">
        <Link href="/" className="text-blue-600 hover:text-blue-800 text-sm font-medium mb-6 inline-block">
          ← Back to Products
        </Link>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="bg-gray-100 rounded-lg aspect-square overflow-hidden">
            <img src={product.image} alt={product.name} className="w-full h-full object-cover" />
          </div>

          <div className="flex flex-col">
            <h1 className="text-3xl font-black text-gray-900 mb-2">{product.name}</h1>
            <p className="text-2xl font-bold text-blue-600 mb-6">${product.price}</p>

            <div className="prose prose-sm text-gray-600 mb-8">
              <p>{product.description}</p>
              <p>Stock: {product.stock}</p>
            </div>

            <div className="mt-auto">
              <div className="bg-gray-50 p-4 rounded-lg border border-gray-100 mb-4">
                <p className="text-sm font-medium text-gray-500 mb-2">
                  Active Strategy: <span className="text-gray-900 font-bold uppercase">Zustand (client component)</span>
                </p>
                <p className="text-xs text-gray-400">
                  The page is a Server Component; only the button below ships JavaScript.
                </p>
              </div>

              <AddToCartButton product={product} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
