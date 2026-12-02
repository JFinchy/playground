import { useMemo, useRef, useState } from "react";

type PaintEvent = { name: string; time: number };

const METRIC_COPY: Record<string, string> = {
  TTFB: "Time to First Byte — how long the browser waited for the server's response to start arriving.",
  FP: "First Paint — the first pixel of any kind hits the screen (can be just a background color).",
  FCP: "First Contentful Paint — the first text, image, or canvas content is painted.",
  LCP: "Largest Contentful Paint — the largest element in the viewport finishes painting. Often updates more than once as bigger elements arrive.",
};

const EVENT_ORDER = ["TTFB", "FP", "FCP", "LCP"];

function upsertEvent(events: PaintEvent[], next: PaintEvent) {
  const rest = events.filter((e) => e.name !== next.name);
  return [...rest, next].sort(
    (a, b) => EVENT_ORDER.indexOf(a.name) - EVENT_ORDER.indexOf(b.name)
  );
}

export function PaintBreakdownDemo() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const observersRef = useRef<PerformanceObserver[]>([]);
  const hasStartedRef = useRef(false);

  const [events, setEvents] = useState<PaintEvent[]>([]);
  const [clsScore, setClsScore] = useState(0);
  const [shiftCount, setShiftCount] = useState(0);
  const [running, setRunning] = useState(false);

  const maxTime = useMemo(
    () => Math.max(...events.map((e) => e.time), 200),
    [events]
  );

  function handleRun() {
    observersRef.current.forEach((o) => o.disconnect());
    observersRef.current = [];
    setEvents([]);
    setClsScore(0);
    setShiftCount(0);
    setRunning(true);
    hasStartedRef.current = true;

    if (iframeRef.current) {
      // A fresh cache-busted URL forces a real navigation (and therefore
      // real paint/LCP/layout-shift entries) every time, not just on first load.
      iframeRef.current.src = `/paint-sandbox.html?t=${Date.now()}`;
    }
  }

  function handleIframeLoad() {
    if (!hasStartedRef.current) return;
    const win = iframeRef.current?.contentWindow;
    if (!win) return;

    // TS's lib.dom types don't expose PerformanceObserver as a Window
    // property (it's declared as a global), so a cross-frame contentWindow
    // needs an explicit cast to construct it.
    const IframePerformanceObserver = (
      win as unknown as { PerformanceObserver: typeof PerformanceObserver }
    ).PerformanceObserver;

    const navEntries = win.performance.getEntriesByType(
      "navigation"
    ) as PerformanceNavigationTiming[];
    if (navEntries[0]) {
      setEvents((prev) =>
        upsertEvent(prev, {
          name: "TTFB",
          time: Math.round(navEntries[0].responseStart),
        })
      );
    }

    const paintObserver = new IframePerformanceObserver((list) => {
      for (const entry of list.getEntriesByType("paint")) {
        const label =
          entry.name === "first-paint"
            ? "FP"
            : entry.name === "first-contentful-paint"
              ? "FCP"
              : null;
        if (label) {
          setEvents((prev) =>
            upsertEvent(prev, { name: label, time: Math.round(entry.startTime) })
          );
        }
      }
    });
    paintObserver.observe({ type: "paint", buffered: true });

    const lcpObserver = new IframePerformanceObserver((list) => {
      const entries = list.getEntries() as (PerformanceEntry & {
        element?: HTMLElement;
      })[];
      const last = entries[entries.length - 1];
      if (!last) return;
      setEvents((prev) =>
        upsertEvent(prev, { name: "LCP", time: Math.round(last.startTime) })
      );
      if (last.element) {
        last.element.style.outline = "3px solid #eb6834";
        last.element.style.outlineOffset = "2px";
      }
    });
    lcpObserver.observe({ type: "largest-contentful-paint", buffered: true });

    const clsObserver = new IframePerformanceObserver((list) => {
      for (const entry of list.getEntries() as (PerformanceEntry & {
        hadRecentInput: boolean;
        value: number;
        sources?: { node?: Node }[];
      })[]) {
        if (entry.hadRecentInput) continue;
        setClsScore((prev) => Math.round((prev + entry.value) * 1000) / 1000);
        setShiftCount((prev) => prev + 1);
        for (const source of entry.sources ?? []) {
          const node = source.node as HTMLElement | undefined;
          if (node && node.style) {
            node.style.outline = "3px solid #d64545";
            node.style.transition = "outline-color 600ms ease";
            setTimeout(() => {
              node.style.outlineColor = "transparent";
            }, 600);
          }
        }
      }
    });
    clsObserver.observe({ type: "layout-shift", buffered: true });

    observersRef.current = [paintObserver, lcpObserver, clsObserver];
    setRunning(false);
  }

  return (
    <div className="space-y-6">
      <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200">
        <h2 className="text-xl font-bold mb-4">Paint Breakdown</h2>
        <p className="text-gray-600 mb-4">
          "Paint" isn't one event — it's several, each measuring something
          different. Click Run to load a small sandbox page (in the frame
          below) that deliberately stages its content in three waves, and
          watch each metric fire against the real element that caused it.
        </p>

        <button
          onClick={handleRun}
          disabled={running}
          className="px-4 py-2 rounded-md bg-blue-600 text-white text-sm font-semibold hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {running ? "Loading…" : "Run"}
        </button>

        <div className="mt-4 border border-gray-200 rounded-lg overflow-hidden">
          <iframe
            ref={iframeRef}
            title="Paint sandbox"
            onLoad={handleIframeLoad}
            className="w-full h-56 bg-gray-50"
          />
        </div>
      </div>

      <div className="bg-white p-6 rounded-lg shadow-sm border border-gray-200">
        <h3 className="font-bold text-gray-900 mb-4">Timeline</h3>
        {events.length === 0 ? (
          <p className="text-sm text-gray-400">
            No data yet — click Run above.
          </p>
        ) : (
          <div className="relative h-16 mb-2">
            <div className="absolute left-0 right-0 top-8 h-px bg-gray-200" />
            {events.map((e) => (
              <div
                key={e.name}
                className="absolute top-0 flex flex-col items-center -translate-x-1/2"
                style={{ left: `${(e.time / maxTime) * 100}%` }}
              >
                <span className="text-[11px] font-semibold text-gray-700 whitespace-nowrap">
                  {e.name}
                </span>
                <span className="text-[10px] text-gray-400 whitespace-nowrap">
                  {e.time}ms
                </span>
                <span className="w-2 h-2 rounded-full bg-blue-600 mt-1" />
              </div>
            ))}
          </div>
        )}

        {shiftCount > 0 && (
          <p className="text-xs text-red-600 mt-4">
            {shiftCount} layout shift{shiftCount > 1 ? "s" : ""} detected —
            cumulative score {clsScore} (flashed red in the sandbox above).
          </p>
        )}

        <dl className="mt-6 space-y-2">
          {EVENT_ORDER.map((name) => (
            <div key={name} className="text-xs">
              <dt className="font-semibold text-gray-800 inline">{name}</dt>
              <dd className="inline text-gray-500"> — {METRIC_COPY[name]}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}
