import { z } from "zod";
import { scaledProductCount } from "./scaling";

export const PerformanceMetricSchema = z.object({
  framework: z.string().min(1),
  // INP replaced FID as a Core Web Vital in March 2024. FID is still accepted so
  // rows recorded before the switch (and any old client) keep validating.
  metricName: z.enum([
    "TTFB", "FCP", "LCP", "CLS", "INP", "DCL", "Load", "FID",
    // Recorded by the audit runner (e2e/scripts/run-audits.ts) from the devtools
    // overlay: Total Blocking Time, the DOM cost of one add-to-cart click
    // (mutations, and ms until the DOM settled), and JS heap after the flow (MB).
    "ProductsPaint", "TBT", "ClickMutations", "ClickSettle", "JSHeap",
  ]),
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
  const count = scaledProductCount(new URLSearchParams(window.location.search).get("count"));
  // Keep scaled visits out of the default-path dashboard series; never record
  // the devtools control flag or other unrelated query parameters.
  const path = `${window.location.pathname}${count === undefined ? "" : `?count=${count}`}`;
  const buffer: PerformanceMetric[] = [];
  let flushed = false;

  const record = (metricName: PerformanceMetric["metricName"], value: number) => {
    buffer.push({ framework, metricName, value, path, testSession: sessionId });
  };

  // Chrome can deliver the navigation entry twice to an observer registered
  // before the load event (seen in web-react), so record it once.
  let navigationRecorded = false;
  new PerformanceObserver((list) => {
    for (const entry of list.getEntriesByType("navigation") as PerformanceNavigationTiming[]) {
      if (navigationRecorded) continue;
      navigationRecorded = true;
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

  // INP: the slowest interaction on the page (input to next paint). Event
  // Timing entries sharing an interactionId belong to one interaction, so take
  // each interaction's longest entry, then the worst interaction. Web Vitals
  // uses the 98th percentile; with fewer than 50 interactions that is the max.
  const interactions = new Map<number, number>();
  const inpObserver = new PerformanceObserver((list) => {
    for (const entry of list.getEntries() as (PerformanceEntry & { interactionId?: number })[]) {
      if (!entry.interactionId) continue;
      const prev = interactions.get(entry.interactionId) ?? 0;
      interactions.set(entry.interactionId, Math.max(prev, entry.duration));
    }
  });
  try {
    inpObserver.observe({ type: "event", buffered: true, durationThreshold: 16 } as PerformanceObserverInit);
  } catch {
    // Event Timing is unsupported (e.g. older Safari): INP is simply not recorded.
  }

  const finalizeAndFlush = () => {
    if (flushed) return;
    flushed = true;
    lcpObserver.disconnect();
    clsObserver.disconnect();
    inpObserver.disconnect();
    record("LCP", lcpValue);
    record("CLS", clsValue);
    // No interaction, no INP: recording 0 would flatter the average.
    if (interactions.size > 0) record("INP", Math.max(...interactions.values()));
    flush(buffer);
  };

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") finalizeAndFlush();
  });
  window.addEventListener("pagehide", finalizeAndFlush);
}
