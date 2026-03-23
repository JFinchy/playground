import { AddToCartButton } from "@/components/AddToCartButton";
import Link from "next/link";

// Simulated data fetch
async function getProduct(id: string) {
  // In a real app, this would be a DB call or API fetch
  // For now, we mock it based on the ID or return a generic one
  return {
    id,
    name: `Product ${id}`,
    description: "This is a detailed description of the product. It has many features and benefits that you will love.",
    price: 99.99,
    image: "https://placehold.co/600x400",
    stock: 10
  };
}

export default async function ProductPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const product = await getProduct(id);

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
      <div className="p-6">
        <Link href="/" className="text-blue-600 hover:underline mb-6 inline-block">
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
              <AddToCartButton product={product} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
