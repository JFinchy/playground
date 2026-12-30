import { Suspense, lazy, useEffect, useState, type ComponentType } from "react";
import { EagerWidget } from "./EagerWidget";

const LazyWidgetLazy = lazy(() => import("./LazyWidget"));

const CHART_INK = "#0b0b0b";
const CHART_GRID = "#e1e0d9";

type MemoryPerformance = Performance & {
  memory?: { usedJSHeapSize: number; totalJSHeapSize: number };
};

function useMemorySamples() {
  const [samples, setSamples] = useState<number[]>([]);
  const supported = typeof (performance as MemoryPerformance).memory !== "undefined";

  useEffect(() => {
    if (!supported) return;
    const id = setInterval(() => {
      const used = (performance as MemoryPerformance).memory!.usedJSHeapSize;
      setSamples((prev) => [...prev.slice(-59), used]);
    }, 500);
    return () => clearInterval(id);
  }, [supported]);

  return { samples, supported };
}

function MemorySparkline({ values }: { values: number[] }) {
  if (values.length < 2) {
    return <p className="text-xs text-gray-500 italic">Collecting samples…</p>;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const width = 260;
  const height = 48;
  const points = values
    .map((v, i) => {
      const x = (i / (values.length - 1)) * width;
      const y = height - ((v - min) / range) * height;
      return `${x.toFixed(1)},${y.toFixed(1)}`;
    })
    .join(" ");

  return (
    <div>
      <svg width={width} height={height} className="overflow-visible">
        <line x1={0} y1={height} x2={width} y2={height} stroke={CHART_GRID} />
        <polyline points={points} fill="none" stroke={CHART_INK} strokeWidth={1.5} />
      </svg>
      <p className="text-[11px] text-gray-500 mt-1">
        {(values[values.length - 1] / 1_048_576).toFixed(1)} MB used JS heap (live)
      </p>
    </div>
  );
}

export function LoadingMemoryDemo() {
  const { samples, supported } = useMemorySamples();

  const [eagerVisible, setEagerVisible] = useState(false);
  const [eagerMs, setEagerMs] = useState<number | null>(null);

  const [lazyVisible, setLazyVisible] = useState(false);
  const [lazyMs, setLazyMs] = useState<number | null>(null);

  const [prefetchStatus, setPrefetchStatus] = useState<"idle" | "loading" | "ready">("idle");
  const [prefetchLoadMs, setPrefetchLoadMs] = useState<number | null>(null);
  const [prefetchClickMs, setPrefetchClickMs] = useState<number | null>(null);
  const [PrefetchComp, setPrefetchComp] = useState<ComponentType | null>(null);
  const [prefetchVisible, setPrefetchVisible] = useState(false);

  function handleShowEager() {
    const t0 = performance.now();
    setEagerVisible(true);
    setEagerMs(Math.round(performance.now() - t0));
  }

  function handleLoadLazy() {
    const t0 = performance.now();
    setLazyMs(null);
    setLazyVisible(true);
    import("./LazyWidget").then(() => {
      setLazyMs(Math.round(performance.now() - t0));
    });
  }

  function handlePrefetchHover() {
    if (prefetchStatus !== "idle") return;
    setPrefetchStatus("loading");
    const t0 = performance.now();
    import("./PrefetchWidget").then((mod) => {
      setPrefetchLoadMs(Math.round(performance.now() - t0));
      setPrefetchComp(() => mod.PrefetchWidget);
      setPrefetchStatus("ready");
    });
  }

  function handlePrefetchClick() {
    const t0 = performance.now();
    if (prefetchStatus === "ready") {
      setPrefetchVisible(true);
      setPrefetchClickMs(Math.round(performance.now() - t0));
    } else {
      setPrefetchVisible(true);
      setPrefetchClickMs(null);
      handlePrefetchHover();
    }
  }

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200">
        <h2 className="text-xl font-bold mb-4">Loading Strategies</h2>
        <p className="text-gray-600 mb-6">
          The same "heavy" widget (400 rows, ~150ms of simulated init cost),
          loaded three different ways. Each stopwatch measures the time
          <em> from the user action to the widget being visible</em> — but
          the eager cost was already paid before you clicked anything.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          <div className="p-4 border rounded-lg bg-gray-50 border-gray-200">
            <h3 className="font-bold text-gray-800 mb-1">Eager</h3>
            <p className="text-xs text-gray-500 mb-3">
              Statically imported — bundled into this page's chunk. Its
              150ms init cost already ran before you saw this page at all.
            </p>
            <button
              onClick={handleShowEager}
              className="text-xs px-3 py-1.5 rounded bg-gray-800 text-white font-semibold hover:bg-gray-900"
            >
              Show
            </button>
            {eagerMs !== null && (
              <p className="text-[11px] font-mono text-gray-500 mt-2">
                click → visible: {eagerMs}ms
              </p>
            )}
            {eagerVisible && (
              <div className="mt-3">
                <EagerWidget />
              </div>
            )}
          </div>

          <div className="p-4 border rounded-lg bg-blue-50 border-blue-200">
            <h3 className="font-bold text-blue-800 mb-1">
              Lazy (<code>React.lazy</code>)
            </h3>
            <p className="text-xs text-blue-700 mb-3">
              Not fetched until clicked — its own chunk, loaded and
              evaluated on demand behind a Suspense boundary.
            </p>
            <button
              onClick={handleLoadLazy}
              className="text-xs px-3 py-1.5 rounded bg-blue-600 text-white font-semibold hover:bg-blue-700"
            >
              Load
            </button>
            {lazyMs !== null && (
              <p className="text-[11px] font-mono text-blue-700 mt-2">
                click → loaded: {lazyMs}ms
              </p>
            )}
            {lazyVisible && (
              <div className="mt-3">
                <Suspense
                  fallback={
                    <p className="text-xs text-blue-400 italic">Loading chunk…</p>
                  }
                >
                  <LazyWidgetLazy />
                </Suspense>
              </div>
            )}
          </div>

          <div className="p-4 border rounded-lg bg-green-50 border-green-200">
            <h3 className="font-bold text-green-800 mb-1">Prefetch on hover</h3>
            <p className="text-xs text-green-700 mb-3">
              Fetching starts on hover, so if you pause before clicking, the
              click itself is nearly free.
            </p>
            <button
              onMouseEnter={handlePrefetchHover}
              onClick={handlePrefetchClick}
              className="text-xs px-3 py-1.5 rounded bg-green-700 text-white font-semibold hover:bg-green-800"
            >
              {prefetchStatus === "loading"
                ? "Prefetching…"
                : prefetchStatus === "ready"
                  ? "Ready — click to show"
                  : "Hover, then click"}
            </button>
            {prefetchLoadMs !== null && (
              <p className="text-[11px] font-mono text-green-700 mt-2">
                hover → prefetched: {prefetchLoadMs}ms
              </p>
            )}
            {prefetchClickMs !== null && (
              <p className="text-[11px] font-mono text-green-700">
                click → visible: {prefetchClickMs}ms
              </p>
            )}
            {prefetchVisible && PrefetchComp && (
              <div className="mt-3">
                <PrefetchComp />
              </div>
            )}
          </div>
        </div>

        <div className="mt-6 overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="text-left text-gray-500 border-b border-gray-200">
                <th className="py-2 pr-4 font-semibold">Strategy</th>
                <th className="py-2 pr-4 font-semibold">Initial bundle cost</th>
                <th className="py-2 pr-4 font-semibold">Time-to-interactive here</th>
                <th className="py-2 font-semibold">Perceived latency</th>
              </tr>
            </thead>
            <tbody className="text-gray-700">
              <tr className="border-b border-gray-100">
                <td className="py-2 pr-4 font-medium">Eager</td>
                <td className="py-2 pr-4">Highest — paid by every visitor, used or not</td>
                <td className="py-2 pr-4">Instant on click (already resident)</td>
                <td className="py-2">None on click, but slows initial page load</td>
              </tr>
              <tr className="border-b border-gray-100">
                <td className="py-2 pr-4 font-medium">Lazy</td>
                <td className="py-2 pr-4">Lowest — nothing shipped until needed</td>
                <td className="py-2 pr-4">A real gap on first use (fetch + eval)</td>
                <td className="py-2">Visible "loading" moment, but only for users who need it</td>
              </tr>
              <tr>
                <td className="py-2 pr-4 font-medium">Prefetch on hover</td>
                <td className="py-2 pr-4">Same as lazy, just started earlier</td>
                <td className="py-2 pr-4">Near-instant if hovered long enough first</td>
                <td className="py-2">Best of both — but wastes work if never clicked</td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200">
        <h3 className="font-bold text-gray-900 mb-2">Live JS heap</h3>
        <p className="text-xs text-gray-500 mb-3">
          {supported
            ? "Toggle the widgets above and watch usedJSHeapSize move. This is a non-standard Chromium-only API — it won't appear in Firefox or Safari."
            : "performance.memory isn't available in this browser (it's a non-standard, Chromium-only API) — open this page in Chrome to see a live reading."}
        </p>
        {supported && <MemorySparkline values={samples} />}

        <p className="text-xs text-gray-500 mt-6">
          The same trade-off applies to this app's own cart strategies (see{" "}
          <code className="px-1 bg-gray-100 text-gray-600 rounded">The Lab</code> → strategy
          switcher in the header): the Context version keeps everything in
          one always-subscribed tree and re-renders more of the app per
          update; Zustand keeps state outside React and lets components
          subscribe to just the slice they read, so idle memory and
          re-render cost both drop; TanStack Query adds its own cache
          overhead on top but avoids duplicating server state into a second
          client store. None of that shows up as a chunk you can defer —
          it's the shape of the state, not when it loads, that drives
          memory here.
        </p>
      </div>
    </div>
  );
}
