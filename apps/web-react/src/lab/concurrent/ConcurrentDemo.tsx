import { useDeferredValue, useState, useMemo } from "react";

// Generate a large list of items
const ITEMS = Array.from({ length: 10000 }).map((_, i) => ({
  id: i,
  text: `Item ${i + 1} - ${Math.random().toString(36).substring(7)}`,
}));

function HeavyList({ query }: { query: string }) {
  const filteredItems = useMemo(() => {
    // Artificial slowdown. Deliberately impure: the blocked render is what the
    // demo shows useDeferredValue keeping the input responsive through.
    // eslint-disable-next-line react-hooks/purity
    const start = performance.now();
    // eslint-disable-next-line react-hooks/purity
    while (performance.now() - start < 20) {
      // Burn 20ms per render to simulate complex logic
    }

    return ITEMS.filter((item) =>
      item.text.toLowerCase().includes(query.toLowerCase())
    );
  }, [query]);

  return (
    <ul className="space-y-1">
      {filteredItems.map((item) => (
        <li key={item.id} className="p-2 border rounded text-sm bg-white">
          {item.text}
        </li>
      ))}
    </ul>
  );
}

export function ConcurrentDemo() {
  const [query, setQuery] = useState("");
  
  // High-priority update: The input field itself
  // Low-priority update: The deferred value for the list
  const deferredQuery = useDeferredValue(query);
  
  const isStale = query !== deferredQuery;

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200">
        <h2 className="text-xl font-bold mb-4">Concurrent Rendering Demo</h2>
        <p className="text-gray-600 mb-4">
          Type in the input below. Notice how the input remains responsive (high priority) 
          even though the list filtering is artificially slow (20ms blocking per render).
          React creates a parallel version of the UI for the expensive update.
        </p>

        <div className="mb-6">
          <label className="block text-sm font-medium text-gray-700 mb-1">
            Search 10,000 Items (Laggy List)
          </label>
          <input
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className="w-full p-2 border border-gray-300 rounded-md focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
            placeholder="Type quickly..."
          />
        </div>

        <div className="relative">
          {/* Status Indicator */}
          <div className="flex justify-between items-center mb-2">
            <span className="text-sm text-gray-500">
              List Query: <span className="font-mono bg-gray-100 text-gray-600 px-1">{deferredQuery || "(empty)"}</span>
            </span>
            {isStale && (
              <span className="text-xs font-bold text-amber-600 animate-pulse bg-amber-100 px-2 py-1 rounded">
                Rendering...
              </span>
            )}
          </div>

          <div className={`transition-opacity duration-200 ${isStale ? "opacity-50" : "opacity-100"}`}>
            <HeavyList query={deferredQuery} />
          </div>
        </div>
      </div>
    </div>
  );
}
