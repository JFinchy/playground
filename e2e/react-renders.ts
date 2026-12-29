/**
 * Counts React commits and component renders in a production build.
 *
 * `<Profiler>` reports nothing in production, but react-dom still calls the
 * DevTools hook after every commit, so a stand-in hook installed before the page
 * loads sees them all, with no code in the app. A component counts when React
 * ran it: it mounted, or its fiber carries the PerformedWork flag (a bail-out
 * does not).
 */
import type { Browser } from "@playwright/test";
import { gzipSync } from "node:zlib";
import { stubRemoteImages } from "./stabilize";

export interface RenderCounts {
  /** Commits and component renders caused by the first Add (before any tick). */
  addCommits: number;
  addRenders: number;
  /** The same per one-second timer tick, averaged over three. */
  tickCommits: number;
  tickRenders: number;
  /** Every script the page loaded, gzipped, in KB. */
  jsGzipKB: number;
}

const HOOK = `
(() => {
  const counts = (window.__reactCounts = { commits: 0, renders: 0 });
  // FunctionComponent, ClassComponent, ForwardRef, SimpleMemoComponent
  const isComponent = (f) => f.tag === 0 || f.tag === 1 || f.tag === 11 || f.tag === 15;
  const mounted = (f) => {
    if (isComponent(f)) counts.renders++;
    for (let c = f.child; c; c = c.sibling) mounted(c);
  };
  const updated = (f) => {
    const prev = f.alternate;
    if (prev === null) return mounted(f);
    if (isComponent(f) && f.flags & 1) counts.renders++;
    // Same child pointer: React bailed out of the whole subtree.
    if (f.child !== prev.child) for (let c = f.child; c; c = c.sibling) updated(c);
  };
  window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = {
    supportsFiber: true,
    renderers: new Map(),
    inject: () => 1,
    checkDCE() {},
    onScheduleFiberRoot() {},
    onCommitFiberUnmount() {},
    onPostCommitFiberRoot() {},
    onCommitFiberRoot(_id, root) {
      counts.commits++;
      updated(root.current);
    },
  };
})();
`;

/** An untimed visit of its own, so walking the fiber tree never skews a timing. */
export async function countRenders(browser: Browser, url: string): Promise<RenderCounts> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    await context.addInitScript(HOOK);
    const page = await context.newPage();
    await stubRemoteImages(page);
    await page.route("**/telemetry", (route) => route.abort());
    const scripts: Promise<number>[] = [];
    page.on("response", (res) => {
      if (res.request().resourceType() === "script") {
        scripts.push(res.body().then((body) => gzipSync(body).length));
      }
    });
    await page.goto(url);
    const add = page.getByRole("button", { name: "Add", exact: true }).first();
    await add.waitFor({ state: "visible", timeout: 30_000 });
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1000);

    const read = () =>
      page.evaluate(() => ({ ...(window as unknown as { __reactCounts: { commits: number; renders: number } }).__reactCounts }));
    const before = await read();
    if (before.commits === 0) throw new Error("the React DevTools hook saw no commits");
    await add.click();
    const clicked = Date.now();
    const at = async (ms: number) => {
      await page.waitForTimeout(Math.max(0, clicked + ms - Date.now()));
      return read();
    };
    const afterAdd = await at(600); // the first tick is due at 1000
    const fromTick = await at(1500);
    const toTick = await at(4500); // three ticks later
    const badge = await page.locator('button[aria-label="Open cart"] span').textContent();
    if (badge?.trim() !== "1") throw new Error(`Add did not reach the cart (badge: ${badge})`);

    const bytes = (await Promise.all(scripts)).reduce((a, b) => a + b, 0);
    return {
      addCommits: afterAdd.commits - before.commits,
      addRenders: afterAdd.renders - before.renders,
      tickCommits: (toTick.commits - fromTick.commits) / 3,
      tickRenders: (toTick.renders - fromTick.renders) / 3,
      jsGzipKB: bytes / 1024,
    };
  } finally {
    await context.close();
  }
}
