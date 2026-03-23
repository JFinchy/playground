import { useQuery } from "@tanstack/react-query";
import { getApi } from "../lib/api";
import { usePlayground } from "../context/PlaygroundContext";
import { useCartContext } from "../context/CartContext";
import { useCartStore } from "../lib/store";
import { useAddToCartMutation } from "../lib/cart-query";
import { useParams, Link } from "@tanstack/react-router";

export function ProductDetail() {
  const { productId } = useParams({ from: '/product/$productId' });
  const { strategy, apiStrategy } = usePlayground();

  const { data: product, isLoading, error } = useQuery({
    queryKey: ["product", productId, apiStrategy],
    queryFn: () => getApi(apiStrategy).getProduct(productId),
  });

  // Strategy 1: Context
  const { addItem: addItemContext } = useCartContext();

  // Strategy 2: Zustand
  const addItemZustand = useCartStore((state) => state.addItem);

  // Strategy 3: Query
  const { mutate: addItemQuery } = useAddToCartMutation();

  const handleAddToCart = () => {
    if (!product) return;
    switch (strategy) {
      case "context":
        addItemContext(product);
        break;
      case "zustand":
        addItemZustand(product);
        break;
      case "query":
        addItemQuery(product);
        break;
    }
  };

  if (isLoading) return <div className="p-8 text-center text-gray-500">Loading product details...</div>;
  if (error || !product) return <div className="p-8 text-center text-red-500">Product not found</div>;

  return (
    <div className="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
      <div className="p-6">
        <Link to="/" className="text-blue-600 hover:text-blue-800 text-sm font-medium mb-6 inline-block">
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
                  Active Strategy: <span className="text-gray-900 font-bold uppercase">{strategy}</span>
                </p>
                <p className="text-xs text-gray-400">
                  Adding to cart will update the {strategy} store. Watch the State Viewer above!
                </p>
              </div>

              <button 
                onClick={handleAddToCart}
                className="w-full bg-blue-600 text-white py-3 px-6 rounded-lg font-bold text-lg hover:bg-blue-700 transition-colors active:scale-95 shadow-md hover:shadow-lg"
              >
                Add to Cart
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
