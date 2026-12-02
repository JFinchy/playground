import { z } from "zod";

export const PerformanceMetricSchema = z.object({
  framework: z.string().min(1),
  metricName: z.enum(["TTFB", "FCP", "LCP", "CLS", "FID", "DCL", "Load"]),
  value: z.number(),
  path: z.string().min(1),
  testSession: z.string().uuid(),
});

export type PerformanceMetric = z.infer<typeof PerformanceMetricSchema>;

export const TelemetryPayloadSchema = z.union([
  PerformanceMetricSchema,
  z.array(PerformanceMetricSchema),
]);

export type TelemetryPayload = z.infer<typeof TelemetryPayloadSchema>;

const SESSION_KEY = "techstore-telemetry-session";
const TELEMETRY_URL = "http://localhost:3001/telemetry";

function getSessionId(): string {
  let id = sessionStorage.getItem(SESSION_KEY);
  if (!id) {
    id = crypto.randomUUID();
    sessionStorage.setItem(SESSION_KEY, id);
  }
  return id;
}

function flush(metrics: PerformanceMetric[]) {
  if (metrics.length === 0) return;

  // navigator.sendBeacon is deliberately not used here: for a cross-origin
  // JSON body it triggers a CORS preflight, and Chrome has been observed to
  // report the beacon as successfully queued (returns true) even when the
  // actual POST then fails — there's no way to detect that from the
  // sendBeacon return value. `fetch` with `keepalive: true` is the modern
  // replacement recommended for exactly this unload-time use case, and
  // survives the page going away just like sendBeacon does.
  fetch(TELEMETRY_URL, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(metrics),
    keepalive: true,
  }).catch(() => {});
}

export function initPerformanceTracker(framework: string) {
  if (typeof window === "undefined") return;

  const sessionId = getSessionId();
  const path = window.location.pathname;
  const buffer: PerformanceMetric[] = [];
  let flushed = false;

  const record = (metricName: PerformanceMetric["metricName"], value: number) => {
    buffer.push({ framework, metricName, value, path, testSession: sessionId });
  };

  new PerformanceObserver((list) => {
    for (const entry of list.getEntriesByType("navigation") as PerformanceNavigationTiming[]) {
      record("TTFB", entry.responseStart);
      record("DCL", entry.domContentLoadedEventEnd);
      record("Load", entry.loadEventEnd);
    }
  }).observe({ type: "navigation", buffered: true });

  new PerformanceObserver((list) => {
    for (const entry of list.getEntriesByType("paint")) {
      if (entry.name === "first-contentful-paint") record("FCP", entry.startTime);
    }
  }).observe({ type: "paint", buffered: true });

  let lcpValue = 0;
  const lcpObserver = new PerformanceObserver((list) => {
    const entries = list.getEntries();
    lcpValue = entries[entries.length - 1].startTime;
  });
  lcpObserver.observe({ type: "largest-contentful-paint", buffered: true });

  let clsValue = 0;
  const clsObserver = new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as (PerformanceEntry & {
      hadRecentInput: boolean;
      value: number;
    })[]) {
      if (!entry.hadRecentInput) clsValue += entry.value;
    }
  });
  clsObserver.observe({ type: "layout-shift", buffered: true });

  const fidObserver = new PerformanceObserver((list) => {
    const entry = list.getEntries()[0] as
      | (PerformanceEntry & { processingStart: number })
      | undefined;
    if (entry) record("FID", entry.processingStart - entry.startTime);
  });
  fidObserver.observe({ type: "first-input", buffered: true });

  const finalizeAndFlush = () => {
    if (flushed) return;
    flushed = true;
    lcpObserver.disconnect();
    clsObserver.disconnect();
    record("LCP", lcpValue);
    record("CLS", clsValue);
    flush(buffer);
  };

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") finalizeAndFlush();
  });
  window.addEventListener("pagehide", finalizeAndFlush);
}
