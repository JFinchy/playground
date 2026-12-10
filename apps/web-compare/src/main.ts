/**
 * Side-by-side compare page: all six storefronts in one view, driven together.
 *
 * Each app runs on its own dev server and is embedded in an iframe. That is
 * the only way to put them on one page: Phoenix renders on the server over a
 * websocket, Leptos is WASM, and Next.js has its own server and router, so
 * none of them can be mounted as a module inside a shared page.
 *
 * The toolbar talks to each app through the devtools overlay's compare bridge
 * (packages/devtools/src/bridge.ts): it runs the same action everywhere, flips
 * overlay features, and collects each app's numbers.
 */
import {
  BRIDGE,
  type ActionSample,
  type BridgeCommand,
  type CompareAction,
  type DevtoolsStats,
  type FromFrame,
  type ToFrame,
} from "@techstore/devtools";
import { frameworkColor } from "@techstore/types";
import "./style.css";

interface AppDef {
  id: string;
  label: string;
  port: number;
  start: string;
}

const APPS: AppDef[] = [
  { id: "react", label: "React", port: 4000, start: "pnpm --filter web-react dev" },
  { id: "solid", label: "Solid", port: 4001, start: "pnpm --filter web-solid dev" },
  { id: "svelte", label: "SvelteKit", port: 4002, start: "pnpm --filter web-svelte dev" },
  { id: "next", label: "Next.js", port: 4003, start: "pnpm --filter web-next dev" },
  { id: "leptos", label: "Leptos", port: 4004, start: "pnpm --filter web-leptos dev" },
  { id: "phoenix", label: "Phoenix LiveView", port: 4005, start: "cd apps/web-phoenix && mix phx.server" },
];

/** The apps are desktop layouts; frames render at this size and are scaled to fit. */
const FRAME_W = 1280;
const FRAME_H = 900;
const HELLO_TIMEOUT_MS = 20_000;
const COMMAND_TIMEOUT_MS = 10_000;
const PROBE_EVERY_MS = 3000;
const STORAGE_KEY = "techstore-compare:v1";

type Status = "checking" | "down" | "loading" | "live" | "silent";

interface AppState {
  def: AppDef;
  url: string;
  status: Status;
  stats: DevtoolsStats | null;
  card: HTMLElement;
  frame: HTMLIFrameElement;
  helloTimer?: number;
  probeTimer?: number;
}

interface Prefs {
  highlight: boolean;
  hud: boolean;
  layoutShifts: boolean;
  together: boolean;
  columns: number;
  hidden: string[];
}

const prefs: Prefs = {
  highlight: true,
  hud: false,
  layoutShifts: true,
  together: false,
  columns: 3,
  hidden: [],
  ...JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}"),
};
const savePrefs = () => localStorage.setItem(STORAGE_KEY, JSON.stringify(prefs));

// ------------------------------------------------------------------ helpers

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Record<string, string> = {},
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  el.append(...children);
  return el;
}

const fmtMs = (v: number | null | undefined) => (v === null || v === undefined ? "–" : `${Math.round(v)} ms`);

// ---------------------------------------------------------- bridge plumbing

let nextId = 1;
const pending = new Map<number, (msg: Extract<FromFrame, { kind: "result" }>) => void>();

function send(app: AppState, command: BridgeCommand): Promise<Extract<FromFrame, { kind: "result" }>> {
  const id = nextId++;
  const msg: ToFrame = { bridge: BRIDGE, kind: "command", id, command };
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      pending.delete(id);
      resolve({ bridge: BRIDGE, kind: "result", id, ok: false, error: "no answer (timed out)" });
    }, COMMAND_TIMEOUT_MS);
    pending.set(id, (res) => {
      clearTimeout(timer);
      resolve(res);
    });
    app.frame.contentWindow?.postMessage(msg, new URL(app.url).origin);
  });
}

/** Pushes the toolbar's overlay settings into one app. */
function applyPrefs(app: AppState) {
  void send(app, { op: "set", feature: "open", on: false });
  void send(app, { op: "set", feature: "highlight", on: prefs.highlight });
  void send(app, { op: "set", feature: "hud", on: prefs.hud });
  void send(app, { op: "set", feature: "layoutShifts", on: prefs.layoutShifts });
}

window.addEventListener("message", (e) => {
  const msg = e.data as FromFrame | undefined;
  if (msg?.bridge !== BRIDGE) return;
  const app = states.find((s) => s.frame.contentWindow === e.source);
  if (!app) return;
  if (msg.kind === "hello") {
    clearTimeout(app.helloTimer);
    setStatus(app, "live");
    applyPrefs(app);
  } else if (msg.kind === "stats") {
    if (app.status !== "live") setStatus(app, "live");
    app.stats = msg.stats;
    renderStats(app);
  } else if (msg.kind === "result") {
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  }
});

// ------------------------------------------------------------ app lifecycle

/** A no-cors fetch resolves if anything is listening on the port and rejects if not. */
async function isUp(url: string) {
  try {
    await fetch(url, { mode: "no-cors", cache: "no-store" });
    return true;
  } catch {
    return false;
  }
}

async function load(app: AppState) {
  clearTimeout(app.probeTimer);
  clearTimeout(app.helloTimer);
  app.stats = null;
  renderStats(app);
  setStatus(app, "checking");
  if (!(await isUp(app.url))) {
    setStatus(app, "down");
    app.frame.removeAttribute("src");
    // Keep probing, so starting the server later brings the frame up by itself.
    app.probeTimer = window.setTimeout(() => void load(app), PROBE_EVERY_MS);
    return;
  }
  setStatus(app, "loading");
  app.frame.src = app.url;
  app.helloTimer = window.setTimeout(() => {
    if (app.status === "loading") setStatus(app, "silent");
  }, HELLO_TIMEOUT_MS);
}

const STATUS_TEXT: Record<Status, string> = {
  checking: "checking…",
  down: "not running",
  loading: "loading…",
  live: "live",
  silent: "no bridge",
};

function setStatus(app: AppState, status: Status) {
  app.status = status;
  app.card.dataset.status = status;
  app.card.querySelector(".status")!.textContent = STATUS_TEXT[status];
}

function renderStats(app: AppState) {
  const s = app.stats;
  const el = app.card.querySelector<HTMLElement>(".stats")!;
  if (!s) {
    el.textContent = "";
    return;
  }
  const li = s.lastInteraction;
  el.replaceChildren(
    h("span", { title: "Slowest interaction so far (Event Timing)" }, `INP ${fmtMs(s.inp)}`),
    h("span", { title: "Largest Contentful Paint" }, `LCP ${fmtMs(s.lcp)}`),
    h("span", { title: "Total Blocking Time since load" }, `TBT ${fmtMs(s.tbt)}`),
    h("span", { title: "DOM mutations in the last second" }, `${s.mutationsPerSec} mut/s`),
    h(
      "span",
      { class: "last", title: "The overlay's measurement of the last click or input in this app" },
      li ? `last ${li.type}: ${li.mutations} mutations, ${li.ms} ms` : "no clicks yet",
    ),
  );
}

// ----------------------------------------------------------------- actions

const ACTION_LABEL: Record<CompareAction, string> = {
  add: "Add to cart",
  add10: "Add to cart ×10",
  cart: "Open cart",
};

interface RunResult {
  app: AppState;
  sample?: ActionSample;
  error?: string;
}

let running = false;

async function runAction(action: CompareAction) {
  if (running) return;
  const targets = visible().filter((a) => a.status === "live");
  if (targets.length === 0) {
    renderResults(action, [], "No live apps to run it in.");
    return;
  }
  running = true;
  document.body.classList.add("running");
  const one = async (app: AppState): Promise<RunResult> => {
    app.card.classList.add("busy");
    const res = await send(app, { op: "action", action });
    app.card.classList.remove("busy");
    return res.ok ? { app, sample: res.sample } : { app, error: res.error };
  };
  try {
    let results: RunResult[];
    if (prefs.together) {
      results = await Promise.all(targets.map(one));
    } else {
      results = [];
      for (const app of targets) results.push(await one(app));
    }
    renderResults(action, results);
  } finally {
    running = false;
    document.body.classList.remove("running");
  }
}

/** Ranked bars: time until the DOM settled, fastest first, with mutation counts. */
function renderResults(action: CompareAction, results: RunResult[], note?: string) {
  const panel = document.querySelector<HTMLElement>("#results")!;
  const ok = results.filter((r) => r.sample).sort((a, b) => a.sample!.ms - b.sample!.ms);
  const failed = results.filter((r) => !r.sample);
  const max = Math.max(1, ...ok.map((r) => r.sample!.ms));
  const mode = prefs.together ? "all at once" : "one app at a time";

  panel.replaceChildren(
    h("h2", {}, `${ACTION_LABEL[action]} (${mode}): time until the DOM settled`),
    ...(note ? [h("p", { class: "note" }, note)] : []),
    h(
      "div",
      { class: "bars", role: "table", "aria-label": "Results" },
      ...ok.map((r) => {
        const { label, id } = r.app.def;
        const s = r.sample!;
        const bar = h("span", { class: "bar" });
        bar.style.width = `${(s.ms / max) * 100}%`;
        bar.style.background = frameworkColor(id);
        return h(
          "div",
          { class: "row", role: "row", title: `${label}: ${s.ms} ms, ${s.mutations} DOM mutations` },
          h("span", { class: "name", role: "cell" }, h("i", { class: "swatch", style: `background:${frameworkColor(id)}` }), label),
          h("span", { class: "track", role: "cell" }, bar),
          h("span", { class: "value", role: "cell" }, `${s.ms} ms`),
          h("span", { class: "muts", role: "cell" }, `${s.mutations} mutations`),
        );
      }),
    ),
    ...failed.map((r) => h("p", { class: "note" }, `${r.app.def.label}: ${r.error}`)),
  );
}

// -------------------------------------------------------------------- page

const visible = () => states.filter((s) => !prefs.hidden.includes(s.def.id));

function toggle(label: string, checked: boolean, onChange: (on: boolean) => void) {
  const input = h("input", { type: "checkbox" });
  input.checked = checked;
  input.addEventListener("change", () => onChange(input.checked));
  return h("label", { class: "toggle" }, input, label);
}

function button(label: string, onClick: () => void, cls = "") {
  const b = h("button", { type: "button", class: cls }, label);
  b.addEventListener("click", onClick);
  return b;
}

const grid = h("main", { class: "grid" });

const states: AppState[] = APPS.map((def) => {
  const url = `${location.protocol}//${location.hostname}:${def.port}/?devtools=1`;
  const frame = h("iframe", {
    title: `${def.label} storefront`,
    width: String(FRAME_W),
    height: String(FRAME_H),
  });
  const viewport = h("div", { class: "viewport" }, frame);
  const reload = button("Reload", () => void load(state), "small");
  const card = h(
    "section",
    { class: "card", "aria-label": def.label },
    h(
      "header",
      {},
      h("i", { class: "swatch", style: `background:${frameworkColor(def.id)}` }),
      h("strong", {}, def.label),
      h("span", { class: "status" }),
      h("span", { class: "spacer" }),
      reload,
      h("a", { href: url, target: "_blank", rel: "noreferrer", class: "small" }, "Open ↗"),
    ),
    h("div", { class: "stats" }),
    viewport,
    h("p", { class: "down-hint" }, "Start it with ", h("code", {}, def.start)),
  );
  const state: AppState = { def, url, status: "checking", stats: null, card, frame };
  // Scale the 1280px desktop frame to the card's width.
  new ResizeObserver(([entry]) => {
    const scale = entry.contentRect.width / FRAME_W;
    frame.style.transform = `scale(${scale})`;
    viewport.style.height = `${FRAME_H * scale}px`;
  }).observe(viewport);
  return state;
});

function layout() {
  grid.style.setProperty("--cols", String(prefs.columns));
  for (const s of states) s.card.hidden = prefs.hidden.includes(s.def.id);
}

const columns = h("select", { "aria-label": "Columns" });
for (const n of [1, 2, 3]) columns.append(h("option", { value: String(n) }, `${n} per row`));
columns.value = String(prefs.columns);
columns.addEventListener("change", () => {
  prefs.columns = Number(columns.value);
  savePrefs();
  layout();
});

const setFeature = (feature: "highlight" | "hud" | "layoutShifts") => (on: boolean) => {
  prefs[feature] = on;
  savePrefs();
  for (const s of states) if (s.status === "live") void send(s, { op: "set", feature, on });
};

document.querySelector("#app")!.append(
  h(
    "header",
    { class: "top" },
    h("h1", {}, "TechStore, side by side"),
    h(
      "div",
      { class: "toolbar" },
      h(
        "div",
        { class: "group" },
        button(ACTION_LABEL.add, () => void runAction("add"), "primary"),
        button(ACTION_LABEL.add10, () => void runAction("add10"), "primary"),
        button(ACTION_LABEL.cart, () => void runAction("cart"), "primary"),
        toggle("All at once", prefs.together, (on) => {
          prefs.together = on;
          savePrefs();
        }),
      ),
      h(
        "div",
        { class: "group" },
        toggle("Highlight updates", prefs.highlight, setFeature("highlight")),
        toggle("Metrics HUD", prefs.hud, setFeature("hud")),
        toggle("Layout shifts", prefs.layoutShifts, setFeature("layoutShifts")),
      ),
      h(
        "div",
        { class: "group" },
        button("Reset stats", () => states.forEach((s) => s.status === "live" && void send(s, { op: "reset" }))),
        button("Reload all", () => states.forEach((s) => void load(s))),
        columns,
      ),
      h(
        "div",
        { class: "group apps" },
        ...APPS.map((def) =>
          toggle(def.label, !prefs.hidden.includes(def.id), (on) => {
            prefs.hidden = on ? prefs.hidden.filter((id) => id !== def.id) : [...prefs.hidden, def.id];
            savePrefs();
            layout();
          }),
        ),
      ),
    ),
    h(
      "p",
      { class: "note" },
      "Frames on localhost share one main thread, so one app's work can slow another. ",
      "Run actions one app at a time (the default) for numbers you can compare, and use ",
      h("code", {}, "pnpm bench"),
      " for real measurements.",
    ),
  ),
  h("section", { id: "results", "aria-live": "polite" }),
  grid,
);
grid.append(...states.map((s) => s.card));
layout();
states.forEach((s) => void load(s));
