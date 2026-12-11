/**
 * @techstore/devtools: a framework-agnostic "what just updated?" overlay.
 *
 * It watches the real DOM (MutationObserver) rather than any framework's
 * internals, so it behaves identically in React, Solid, Svelte, Next.js,
 * Leptos (WASM) and Phoenix LiveView. That is the point: the highlights show
 * what each framework actually touched in the DOM, which is the fair
 * cross-framework comparison. (How much *component* work produced those
 * mutations is a separate question, answered by each app's "Renders" counter.)
 *
 * Everything lives outside <body>: the canvas and the panel host are appended
 * to <html>, so the body observer never sees the overlay's own updates.
 */

import { startBridge } from "./bridge";

export { BRIDGE } from "./bridge";
export type { ActionSample, BridgeCommand, CompareAction, FromFrame, ToFrame } from "./bridge";

export type DevtoolsFeature = "highlight" | "hud" | "layoutShifts" | "lcp";

export interface DevtoolsSettings {
  open: boolean;
  highlight: boolean;
  hud: boolean;
  layoutShifts: boolean;
  lcp: boolean;
}

export interface InteractionSample {
  type: string;
  mutations: number;
  elements: number;
  /**
   * Event dispatch until the last DOM mutation after a SETTLE_MS quiet window,
   * in ms. This is not a post-mutation paint timestamp. Includes async work
   * such as a Phoenix LiveView round trip or a TanStack Query mutation.
   */
  ms: number;
  /** False when the quiet-window cap was reached; the timing is then censored. */
  settled: boolean;
}

export interface DevtoolsStats {
  framework: string;
  fps: number;
  mutationsPerSec: number;
  totalMutations: number;
  longTasks: number;
  /** Sum of (duration - 50ms) over long tasks: Total Blocking Time since load. */
  tbt: number;
  heapMB: number | null;
  lcp: number | null;
  cls: number;
  /** Slowest interaction seen (Event Timing API), an approximation of INP. */
  inp: number | null;
  lastInteraction: InteractionSample | null;
}

export interface DevtoolsHandle {
  getStats(): DevtoolsStats;
  getSettings(): DevtoolsSettings;
  set(feature: DevtoolsFeature | "open", on: boolean): void;
  reset(): void;
  destroy(): void;
}

declare global {
  interface Window {
    __techstoreDevtools?: DevtoolsHandle;
  }
}

const STORAGE_KEY = "techstore-devtools:v1";
const FADE_MS = 800;
const HEAT_WINDOW_MS = 1000;
const MAX_TRACKED = 300;
const SETTLE_MS = 150;
const SETTLE_CAP_MS = 3000;

const DEFAULTS: DevtoolsSettings = {
  open: false,
  highlight: true,
  hud: true,
  layoutShifts: true,
  lcp: false,
};

const FEATURE_LABELS: Record<DevtoolsFeature, string> = {
  highlight: "Highlight DOM updates",
  hud: "Metrics HUD",
  layoutShifts: "Flash layout shifts",
  lcp: "Outline LCP element",
};

/**
 * Off when the URL says `?devtools=0`, and by default under automation
 * (navigator.webdriver), so visual-regression baselines never contain it.
 * `?devtools=1` forces it on, e.g. for Playwright checks of the overlay itself.
 */
export function isDevtoolsEnabled(): boolean {
  if (typeof window === "undefined") return false;
  const param = new URLSearchParams(window.location.search).get("devtools");
  if (param === "0") return false;
  if (param === "1") return true;
  return !navigator.webdriver;
}

function loadSettings(): DevtoolsSettings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") };
  } catch {
    return { ...DEFAULTS };
  }
}

/** Blue for a one-off update, through amber, to red for an element updating constantly. */
function heatColor(count: number): string {
  if (count <= 1) return "124, 58, 237"; // violet
  if (count <= 4) return "59, 130, 246"; // blue
  if (count <= 10) return "245, 158, 11"; // amber
  return "239, 68, 68"; // red
}

interface Hit {
  count: number;
  last: number;
}

interface ShiftFlash {
  rect: DOMRectReadOnly;
  at: number;
}

export function initDevtools(framework: string): DevtoolsHandle | undefined {
  if (typeof window === "undefined" || !isDevtoolsEnabled()) return undefined;
  // HMR, React StrictMode and SvelteKit layouts can all call init twice.
  if (window.__techstoreDevtools) return window.__techstoreDevtools;

  const settings = loadSettings();
  const save = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));

  // ---------------------------------------------------------------- stats
  const hits = new Map<Element, Hit>();
  const shifts: ShiftFlash[] = [];
  let totalMutations = 0;
  let mutationStamps: number[] = [];
  let frames: number[] = [];
  let longTasks = 0;
  let tbt = 0;
  let lcp: number | null = null;
  let lcpElement: Element | null = null;
  let cls = 0;
  let inp: number | null = null;
  let lastInteraction: InteractionSample | null = null;
  let pending: {
    type: string;
    t0: number;
    mutations: number;
    elements: Set<Element>;
    lastMutation: number | null;
  } | null = null;

  // ------------------------------------------------------------- DOM layer
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText =
    "position:fixed;inset:0;width:100vw;height:100vh;pointer-events:none;z-index:2147483646";
  const ctx = canvas.getContext("2d")!;

  const host = document.createElement("div");
  host.id = "techstore-devtools";
  host.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:2147483647";
  const shadow = host.attachShadow({ mode: "open" });
  shadow.innerHTML = `
    <style>
      :host { all: initial; }
      * { box-sizing: border-box; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
      .wrap { display: flex; flex-direction: column; align-items: flex-end; gap: 6px; }
      .card { background: rgba(17, 17, 27, 0.92); color: #e4e4e7; border: 1px solid #3f3f46;
              border-radius: 8px; padding: 8px 10px; font-size: 11px; line-height: 1.5;
              box-shadow: 0 4px 16px rgba(0,0,0,.25); backdrop-filter: blur(6px); }
      .hud { min-width: 230px; }
      .row { display: flex; justify-content: space-between; gap: 16px; }
      .k { color: #a1a1aa; }
      .v { color: #fafafa; font-variant-numeric: tabular-nums; }
      .good { color: #4ade80; } .warn { color: #fbbf24; } .bad { color: #f87171; }
      .sep { border-top: 1px solid #3f3f46; margin: 5px 0; }
      .last { color: #c4b5fd; }
      label { display: flex; align-items: center; gap: 8px; cursor: pointer; padding: 2px 0; }
      input { accent-color: #8b5cf6; margin: 0; }
      button { all: unset; cursor: pointer; }
      .pill { background: #111118; color: #e4e4e7; border: 1px solid #3f3f46; border-radius: 999px;
              padding: 5px 11px; font-size: 11px; display: flex; gap: 6px; align-items: center; }
      .pill:hover { border-color: #8b5cf6; }
      .dot { width: 7px; height: 7px; border-radius: 50%; background: #8b5cf6; }
      .reset { color: #a78bfa; margin-top: 4px; }
      .legend { display: flex; gap: 6px; align-items: center; color: #a1a1aa; margin-top: 4px; }
      .sw { width: 9px; height: 9px; border-radius: 2px; display: inline-block; }
      [hidden] { display: none !important; }
    </style>
    <div class="wrap">
      <div class="card hud" part="hud"></div>
      <div class="card panel" part="panel">
        ${(Object.keys(FEATURE_LABELS) as DevtoolsFeature[])
          .map((f) => `<label><input type="checkbox" data-feature="${f}"> ${FEATURE_LABELS[f]}</label>`)
          .join("")}
        <div class="legend">updates/s
          <span class="sw" style="background:rgb(${heatColor(1)})"></span>1
          <span class="sw" style="background:rgb(${heatColor(3)})"></span>2-4
          <span class="sw" style="background:rgb(${heatColor(8)})"></span>5-10
          <span class="sw" style="background:rgb(${heatColor(20)})"></span>10+
        </div>
        <button class="reset" data-action="reset">Reset counters</button>
      </div>
      <button class="pill" data-action="toggle" title="TechStore devtools (Alt+Shift+D)">
        <span class="dot"></span>devtools · ${framework}
      </button>
    </div>`;
  const hud = shadow.querySelector<HTMLElement>(".hud")!;
  const panel = shadow.querySelector<HTMLElement>(".panel")!;

  const syncUi = () => {
    panel.hidden = !settings.open;
    hud.hidden = !settings.hud;
    canvas.hidden = !(settings.highlight || settings.layoutShifts || settings.lcp);
    shadow.querySelectorAll<HTMLInputElement>("input[data-feature]").forEach((input) => {
      input.checked = settings[input.dataset.feature as DevtoolsFeature];
    });
  };

  const set = (feature: DevtoolsFeature | "open", on: boolean) => {
    settings[feature] = on;
    if (feature === "highlight" && !on) hits.clear();
    save();
    syncUi();
  };

  const reset = () => {
    hits.clear();
    shifts.length = 0;
    totalMutations = 0;
    mutationStamps = [];
    longTasks = 0;
    tbt = 0;
    inp = null;
    lastInteraction = null;
  };

  shadow.addEventListener("change", (e) => {
    const input = e.target as HTMLInputElement;
    if (input.dataset.feature) set(input.dataset.feature as DevtoolsFeature, input.checked);
  });
  shadow.addEventListener("click", (e) => {
    const action = (e.target as HTMLElement).closest<HTMLElement>("[data-action]")?.dataset.action;
    if (action === "toggle") set("open", !settings.open);
    if (action === "reset") reset();
  });
  const onKey = (e: KeyboardEvent) => {
    if (e.altKey && e.shiftKey && e.code === "KeyD") set("open", !settings.open);
  };
  window.addEventListener("keydown", onKey);

  // -------------------------------------------------------- observe the DOM
  // Whitespace text and comment nodes: real mutations (morphdom-style patchers
  // such as LiveView's swap them constantly) but invisible, so not outlined.
  const invisible = (n: Node) =>
    n.nodeType === Node.COMMENT_NODE ||
    (n.nodeType === Node.TEXT_NODE && !(n.textContent ?? "").trim());

  const touch = (el: Element | null, now: number) => {
    if (!el || el === document.body || el === document.documentElement) return;
    pending?.elements.add(el);
    if (!settings.highlight) return;
    const hit = hits.get(el);
    if (hit && now - hit.last < HEAT_WINDOW_MS) {
      hit.count++;
      hit.last = now;
    } else {
      if (!hit && hits.size >= MAX_TRACKED) return;
      hits.set(el, { count: 1, last: now });
    }
  };

  const observer = new MutationObserver((records) => {
    const now = performance.now();
    totalMutations += records.length;
    for (let i = 0; i < records.length; i++) mutationStamps.push(now);
    if (pending) {
      pending.mutations += records.length;
      pending.lastMutation = now;
    }
    for (const r of records) {
      if (r.type === "childList") {
        const changed = [...r.addedNodes, ...r.removedNodes].filter((n) => !invisible(n));
        if (changed.length === 0) continue;
        let added = 0;
        r.addedNodes.forEach((n) => {
          if (n.nodeType === Node.ELEMENT_NODE) {
            touch(n as Element, now);
            added++;
          }
        });
        // Removals and visible text swaps: the parent is the thing that changed.
        if (added === 0) touch(r.target as Element, now);
      } else if (r.type === "characterData") {
        if (!invisible(r.target)) touch(r.target.parentElement, now);
      } else {
        touch(r.target as Element, now);
      }
    }
  });

  const startObserving = () => {
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
    });
  };

  // ------------------------------------------- per-interaction DOM cost
  // "This click cost N mutations and took X ms until the DOM settled": the
  // number to compare across frameworks. Settling (rather than stopping at the
  // next frame) is what makes server-driven UIs like LiveView comparable.
  const onInteraction = (e: Event) => {
    const t0 = performance.now();
    const sample = { type: e.type, t0, mutations: 0, elements: new Set<Element>(), lastMutation: null as number | null };
    pending = sample;
    // Two frames: the first runs before paint, the second after it.
    requestAnimationFrame(() =>
      requestAnimationFrame((frameTime) => {
        const check = () => {
          if (pending !== sample) return; // superseded by a newer interaction
          const now = performance.now();
          const quietSince = sample.lastMutation ?? frameTime;
          if (now - quietSince < SETTLE_MS && now - t0 < SETTLE_CAP_MS) {
            setTimeout(check, 25);
            return;
          }
          const end = Math.max(frameTime, sample.lastMutation ?? 0);
          lastInteraction = {
            type: sample.type,
            mutations: sample.mutations,
            elements: sample.elements.size,
            ms: Math.round((end - t0) * 10) / 10,
            settled: now - quietSince >= SETTLE_MS,
          };
          pending = null;
        };
        check();
      }),
    );
  };
  window.addEventListener("click", onInteraction, true);
  window.addEventListener("input", onInteraction, true);

  // --------------------------------------------- performance observers
  const observers: PerformanceObserver[] = [];
  const watch = (type: string, cb: (entries: PerformanceEntryList) => void, extra = {}) => {
    try {
      const po = new PerformanceObserver((list) => cb(list.getEntries()));
      po.observe({ type, buffered: true, ...extra } as PerformanceObserverInit);
      observers.push(po);
    } catch {
      // Entry type unsupported in this browser (e.g. longtask outside Chromium).
    }
  };

  watch("longtask", (entries) => {
    for (const e of entries) {
      longTasks++;
      tbt += Math.max(0, e.duration - 50);
    }
  });
  watch("largest-contentful-paint", (entries) => {
    const last = entries[entries.length - 1] as PerformanceEntry & { element?: Element | null };
    lcp = last.startTime;
    lcpElement = last.element ?? lcpElement;
  });
  watch("layout-shift", (entries) => {
    const now = performance.now();
    for (const e of entries as (PerformanceEntry & {
      value: number;
      hadRecentInput: boolean;
      sources?: { currentRect: DOMRectReadOnly }[];
    })[]) {
      if (!e.hadRecentInput) cls += e.value;
      for (const s of e.sources ?? []) shifts.push({ rect: s.currentRect, at: now });
    }
  });
  watch(
    "event",
    (entries) => {
      for (const e of entries) inp = Math.max(inp ?? 0, e.duration);
    },
    { durationThreshold: 16 },
  );

  // ----------------------------------------------------------- draw loop
  let raf = 0;
  let dpr = 0;
  const resize = () => {
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * dpr);
    canvas.height = Math.round(window.innerHeight * dpr);
  };

  const strokeRect = (r: DOMRect | DOMRectReadOnly, rgb: string, alpha: number, dashed = false) => {
    ctx.setLineDash(dashed ? [6, 4] : []);
    ctx.fillStyle = `rgba(${rgb}, ${0.08 * alpha})`;
    ctx.strokeStyle = `rgba(${rgb}, ${alpha})`;
    ctx.fillRect(r.left, r.top, r.width, r.height);
    ctx.strokeRect(r.left + 0.5, r.top + 0.5, r.width - 1, r.height - 1);
  };

  const draw = (now: number) => {
    frames.push(now);
    if (canvas.width !== Math.round(window.innerWidth * dpr)) resize();
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    ctx.lineWidth = 2;
    ctx.font = "bold 10px ui-monospace, Menlo, monospace";

    if (settings.highlight) {
      for (const [el, hit] of hits) {
        const age = now - hit.last;
        if (age > FADE_MS || !el.isConnected) {
          if (age > HEAT_WINDOW_MS || !el.isConnected) hits.delete(el);
          continue;
        }
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) continue;
        const rgb = heatColor(hit.count);
        const alpha = 1 - age / FADE_MS;
        strokeRect(r, rgb, alpha);
        if (hit.count > 1) {
          const label = `×${hit.count}`;
          const w = ctx.measureText(label).width + 6;
          ctx.fillStyle = `rgba(${rgb}, ${alpha})`;
          ctx.fillRect(r.left, Math.max(0, r.top - 13), w, 13);
          ctx.fillStyle = `rgba(255, 255, 255, ${alpha})`;
          ctx.fillText(label, r.left + 3, Math.max(10, r.top - 3));
        }
      }
    }

    if (settings.layoutShifts) {
      for (let i = shifts.length - 1; i >= 0; i--) {
        const age = now - shifts[i].at;
        if (age > FADE_MS * 2) shifts.splice(i, 1);
        else strokeRect(shifts[i].rect, "239, 68, 68", 1 - age / (FADE_MS * 2), true);
      }
    }

    if (settings.lcp && lcpElement?.isConnected) {
      strokeRect(lcpElement.getBoundingClientRect(), "34, 197, 94", 0.9, true);
    }

    raf = requestAnimationFrame(draw);
  };

  // ------------------------------------------------------------------ HUD
  const getStats = (): DevtoolsStats => {
    const now = performance.now();
    frames = frames.filter((t) => now - t < 1000);
    mutationStamps = mutationStamps.filter((t) => now - t < 1000);
    const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
    return {
      framework,
      fps: frames.length,
      mutationsPerSec: mutationStamps.length,
      totalMutations,
      longTasks,
      tbt: Math.round(tbt),
      heapMB: memory ? Math.round((memory.usedJSHeapSize / 1048576) * 10) / 10 : null,
      lcp: lcp === null ? null : Math.round(lcp),
      cls: Math.round(cls * 1000) / 1000,
      inp: inp === null ? null : Math.round(inp),
      lastInteraction,
    };
  };

  // Thresholds follow web.dev's good / needs-improvement bands.
  const grade = (v: number | null, good: number, poor: number) =>
    v === null ? "" : v <= good ? "good" : v <= poor ? "warn" : "bad";
  const row = (k: string, v: string, cls = "") =>
    `<div class="row"><span class="k">${k}</span><span class="v ${cls}">${v}</span></div>`;

  const renderHud = () => {
    if (!settings.hud) return;
    const s = getStats();
    const li = s.lastInteraction;
    hud.innerHTML =
      row("FPS", String(s.fps), grade(-s.fps, -55, -30)) +
      row("DOM mutations/s", String(s.mutationsPerSec)) +
      row("DOM mutations total", s.totalMutations.toLocaleString()) +
      row("Long tasks · TBT", `${s.longTasks} · ${s.tbt}ms`, grade(s.tbt, 200, 600)) +
      (s.heapMB === null ? "" : row("JS heap", `${s.heapMB} MB`)) +
      `<div class="sep"></div>` +
      row("LCP", s.lcp === null ? "–" : `${s.lcp}ms`, grade(s.lcp, 2500, 4000)) +
      row("CLS", s.cls.toFixed(3), grade(s.cls, 0.1, 0.25)) +
      row("INP (max)", s.inp === null ? "–" : `${s.inp}ms`, grade(s.inp, 200, 500)) +
      `<div class="sep"></div>` +
      (li
        ? `<div class="last">last ${li.type}: ${li.mutations} mutations, ${li.elements} elements, ${li.settled ? `settled in ${li.ms}ms` : "did not settle (cap reached)"}</div>`
        : `<div class="k">click something to measure it</div>`);
  };
  const hudTimer = window.setInterval(renderHud, 250);

  // ---------------------------------------------------------------- mount
  const mount = () => {
    document.documentElement.append(canvas, host);
    resize();
    syncUi();
    renderHud();
    startObserving();
    raf = requestAnimationFrame(draw);
  };
  if (document.body) mount();
  else document.addEventListener("DOMContentLoaded", mount, { once: true });

  const handle: DevtoolsHandle = {
    getStats,
    getSettings: () => ({ ...settings }),
    set,
    reset,
    destroy() {
      stopBridge();
      observer.disconnect();
      observers.forEach((o) => o.disconnect());
      cancelAnimationFrame(raf);
      clearInterval(hudTimer);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onInteraction, true);
      window.removeEventListener("input", onInteraction, true);
      canvas.remove();
      host.remove();
      delete window.__techstoreDevtools;
    },
  };
  window.__techstoreDevtools = handle;
  // Framed by the compare page: let it drive this app and read its numbers.
  const stopBridge = startBridge(framework, handle);
  return handle;
}
