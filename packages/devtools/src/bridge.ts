/**
 * Compare bridge: lets a parent page (apps/web-compare) drive an app embedded
 * in an iframe and read its numbers, over postMessage. Same protocol in every
 * framework, because it lives in the shared overlay and acts on the real DOM.
 *
 * Frame -> parent: `hello` once, then `stats` twice a second, and a `result`
 * per command. Parent -> frame: `command` (run an action, toggle an overlay
 * feature, reset counters). Only active when the page is framed, and it only
 * takes commands from its direct parent on a local origin.
 */
import type { DevtoolsFeature, DevtoolsHandle, DevtoolsSettings, DevtoolsStats } from "./index";

export const BRIDGE = "techstore-bridge:v1";

/** Actions every app supports. (Cart UIs differ per app, so "open cart" is not one.) */
export type CompareAction = "add" | "add10" | "cart";

export type BridgeCommand =
  | { op: "action"; action: CompareAction }
  | { op: "set"; feature: DevtoolsFeature | "open"; on: boolean }
  | { op: "reset" };

/** The DOM cost of one action: mutations until the DOM settled, and how long that took. */
export interface ActionSample {
  action: CompareAction;
  mutations: number;
  ms: number;
}

export type ToFrame = { bridge: typeof BRIDGE; kind: "command"; id: number; command: BridgeCommand };

export type FromFrame =
  | { bridge: typeof BRIDGE; kind: "hello"; framework: string; settings: DevtoolsSettings }
  | { bridge: typeof BRIDGE; kind: "stats"; framework: string; stats: DevtoolsStats; settings: DevtoolsSettings }
  | { bridge: typeof BRIDGE; kind: "result"; id: number; ok: true; sample?: ActionSample }
  | { bridge: typeof BRIDGE; kind: "result"; id: number; ok: false; error: string };

const SETTLE_MS = 150;
const CAP_MS = 5000;
const ADD_BUTTON = /^add/i;
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

const isLocal = (origin: string) => {
  try {
    return LOCAL_HOSTS.has(new URL(origin).hostname);
  } catch {
    return false;
  }
};

/** First visible button whose text or aria-label starts with "Add". */
function findAddButton(): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>("button, [role=button]")) {
    const name = (el.getAttribute("aria-label") ?? el.textContent ?? "").trim();
    if (ADD_BUTTON.test(name) && el.getClientRects().length > 0) return el;
  }
  return null;
}

const nextFrame = () => new Promise<number>((r) => requestAnimationFrame(r));

/**
 * Runs `act` and resolves once the DOM has been quiet for SETTLE_MS (or after
 * CAP_MS). The same rule the overlay uses for a single click, applied to a
 * whole action, so a burst of ten clicks is measured as one unit of work.
 */
async function measure(action: CompareAction, act: () => void): Promise<ActionSample> {
  let mutations = 0;
  let lastMutation: number | null = null;
  const mo = new MutationObserver((records) => {
    mutations += records.length;
    lastMutation = performance.now();
  });
  mo.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
  const t0 = performance.now();
  try {
    act();
    await nextFrame();
    const painted = await nextFrame();
    for (;;) {
      const now = performance.now();
      const quietSince = lastMutation ?? painted;
      if (now - quietSince >= SETTLE_MS || now - t0 >= CAP_MS) break;
      await new Promise((r) => setTimeout(r, 25));
    }
    const end = Math.max(painted, lastMutation ?? 0);
    return { action, mutations, ms: Math.round((end - t0) * 10) / 10 };
  } finally {
    mo.disconnect();
  }
}

/** A button by its exact accessible name (aria-label, else text). */
function findButton(name: string): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>("button, [role=button]")) {
    if ((el.getAttribute("aria-label") ?? el.textContent ?? "").trim() === name) return el;
  }
  return null;
}

async function runAction(action: CompareAction): Promise<ActionSample> {
  if (action === "cart") {
    // Every storefront has the same drawer, opened by an "Open cart" button and
    // closed by "Close". Measure opening it, then close it again unmeasured.
    const open = findButton("Open cart");
    if (!open) throw new Error('no "Open cart" button on this page');
    const sample = await measure(action, () => open.click());
    findButton("Close")?.click();
    return sample;
  }
  const button = findAddButton();
  if (!button) throw new Error('no "Add" button on this page yet');
  const clicks = action === "add10" ? 10 : 1;
  return measure(action, () => {
    for (let i = 0; i < clicks; i++) button.click();
  });
}

export function startBridge(framework: string, handle: DevtoolsHandle): () => void {
  if (window.parent === window) return () => {};

  // Chromium and Safari expose the embedding origin; elsewhere fall back to "*"
  // (stats are not sensitive, and commands are origin-checked below anyway).
  const parentOrigin = window.location.ancestorOrigins?.[0] ?? "*";
  const post = (msg: FromFrame) => window.parent.postMessage(msg, parentOrigin);

  const onMessage = async (e: MessageEvent) => {
    const msg = e.data as ToFrame | undefined;
    if (e.source !== window.parent || !isLocal(e.origin)) return;
    if (msg?.bridge !== BRIDGE || msg.kind !== "command") return;
    const { id, command } = msg;
    try {
      if (command.op === "action") {
        post({ bridge: BRIDGE, kind: "result", id, ok: true, sample: await runAction(command.action) });
        return;
      }
      if (command.op === "set") handle.set(command.feature, command.on);
      if (command.op === "reset") handle.reset();
      post({ bridge: BRIDGE, kind: "result", id, ok: true });
    } catch (err) {
      post({ bridge: BRIDGE, kind: "result", id, ok: false, error: (err as Error).message });
    }
  };
  window.addEventListener("message", onMessage);

  post({ bridge: BRIDGE, kind: "hello", framework, settings: handle.getSettings() });
  const timer = window.setInterval(
    () => post({ bridge: BRIDGE, kind: "stats", framework, stats: handle.getStats(), settings: handle.getSettings() }),
    500,
  );

  return () => {
    clearInterval(timer);
    window.removeEventListener("message", onMessage);
  };
}
