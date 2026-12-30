import { useSyncExternalStore, useState, useEffect } from "react";

// --- The External Store (Simulated) ---
// This mimics a WebSocket connection, a browser API (like navigator.onLine),
// or a mutable global object outside React.

let tickerValue = 0;
const subscribers = new Set<() => void>();

let ticking: ReturnType<typeof setInterval> | undefined;

const tickerStore = {
  subscribe(callback: () => void) {
    subscribers.add(callback);
    // Simulated updates from "outside" React, very fast (every 50ms) but only
    // while something is listening: this module also loads with the storefront.
    ticking ??= setInterval(() => {
      tickerValue++;
      subscribers.forEach((notify) => notify());
    }, 50);
    return () => {
      subscribers.delete(callback);
      if (!subscribers.size) {
        clearInterval(ticking);
        ticking = undefined;
      }
    };
  },
  getSnapshot() {
    return tickerValue;
  },
};

// --- Components ---

function SafeTicker() {
  // useSyncExternalStore ensures this component always sees a consistent snapshot
  // during rendering, preventing "tearing" (visual inconsistencies).
  const value = useSyncExternalStore(tickerStore.subscribe, tickerStore.getSnapshot);
  return <div className="text-4xl font-mono font-bold text-green-600">{value}</div>;
}

function UnsafeTicker() {
  // The "Old Way" - prone to tearing in concurrent mode
  // React might render this component, pause, state updates externally, 
  // then React resumes rendering another component with a DIFFERENT value.
  const [value, setValue] = useState(tickerStore.getSnapshot());

  useEffect(() => {
    const unsubscribe = tickerStore.subscribe(() => {
      setValue(tickerStore.getSnapshot());
    });
    return unsubscribe;
  }, []);

  return <div className="text-4xl font-mono font-bold text-red-600">{value}</div>;
}

export function ExternalStoreDemo() {
  const [isPaused] = useState(false);

  // Artificial heavy work to force React to time-slice. Deliberately impure: a
  // slow render is what provokes the tearing this demo exists to show.
  // eslint-disable-next-line react-hooks/purity
  const start = performance.now();
  // eslint-disable-next-line react-hooks/purity
  while (performance.now() - start < (isPaused ? 0 : 5)) {
    // block main thread slightly to provoke tearing in concurrent features
  }

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200">
        <h2 className="text-xl font-bold mb-4">Tearing Prevention Demo</h2>
        <p className="text-gray-600 mb-6">
          This demo simulates a fast-moving external data source (a ticker updating every 50ms).
          In a Concurrent React environment (like when we are also doing the heavy filtering above),
          reading from external mutable sources in <code>useEffect</code> can lead to "tearing" — 
          where different parts of the UI show different values for the same data during the same render pass.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          <div className="p-4 border rounded-lg bg-green-50 border-green-200">
            <h3 className="font-bold text-green-800 mb-2">Safe (useSyncExternalStore)</h3>
            <p className="text-xs text-green-700 mb-4">
              React subscribes to the store and forces a synchronous re-render if the value changes
              during a concurrent render pass, ensuring consistency.
            </p>
            <SafeTicker />
          </div>

          <div className="p-4 border rounded-lg bg-red-50 border-red-200">
            <h3 className="font-bold text-red-800 mb-2">Unsafe (useEffect + useState)</h3>
            <p className="text-xs text-red-700 mb-4">
              Updates are scheduled via <code>setState</code>. If React yields to the browser 
              and the store updates in between, this might lag or show inconsistent data relative to other components.
            </p>
            <UnsafeTicker />
          </div>
        </div>
      </div>
    </div>
  );
}
