import { STRATEGIES, connected, strategyName, switchStrategy, useCount, useItems, useSubtotal, type StrategyName } from "../cart";

/** The live store's contents, and every other store it can be swapped for. */
export const StateViewer = connected(function StateViewer() {
  const items = useItems();
  const count = useCount();
  const subtotal = useSubtotal();

  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
      <div className="p-4 rounded-lg shadow-sm bg-blue-50 border-blue-200 border-2">
        <h2 className="font-bold text-lg mb-2 text-blue-700">{STRATEGIES[strategyName]} cart</h2>
        <div className="text-sm text-gray-800">
          <p className="font-medium">Total Items: <span className="font-semibold">{count}</span></p>
          <p className="font-medium">Total Price: <span className="font-semibold">${subtotal.toFixed(2)}</span></p>
          {items.length > 0 && (
            <div className="mt-2 text-xs max-h-24 overflow-y-auto bg-white p-2 rounded-md border border-gray-100">
              <p className="font-semibold mb-1 text-gray-600">Items:</p>
              <ul className="list-disc list-inside space-y-0.5">
                {items.map((item) => (
                  <li key={item.product.id}>{item.product.name} x {item.quantity} (${(item.product.price * item.quantity).toFixed(2)})</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      <div className="p-4 rounded-lg bg-gray-50 border-gray-200 border text-sm text-gray-700">
        <p className="font-bold mb-2">Swap the store</p>
        <p className="text-xs text-gray-500 mb-3">
          Each is its own chunk with its own cart. The page reloads with <code>?strategy=</code>.
        </p>
        <div className="flex flex-wrap gap-2">
          {(Object.keys(STRATEGIES) as StrategyName[]).map((name) => (
            <button
              key={name}
              type="button"
              onClick={() => switchStrategy(name)}
              aria-pressed={name === strategyName}
              className="text-xs border border-gray-200 rounded px-2 py-1 bg-white aria-pressed:bg-blue-600 aria-pressed:text-white"
            >
              {STRATEGIES[name]}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
});
