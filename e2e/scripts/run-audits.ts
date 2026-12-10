/**
 * Automated audit runner: the same flow in every app, measured the same way,
 * posted to the Performance Dashboard as one test session.
 *
 *   pnpm bench                           # every app that responds, 5 runs each
 *   RUNS=10 APPS=web-react,web-solid pnpm bench
 *   pnpm bench:prod                      # production builds
 *   pnpm bench --aa                      # also bench the first app twice: the noise floor
 *
 * Per app: one untimed warm-up visit (dev servers compile on first request).
 * Then RUNS rounds; each round visits every app once, in a rotated order, so
 * drift on the machine (thermals, background work) lands on every app alike
 * rather than on whichever app ran last. Each visit is a fresh browser context:
 *   1. load "/" and wait for the product grid,
 *   2. read load metrics (TTFB, FCP, DCL, Load, LCP, CLS),
 *   3. wait for the page to go idle, click the first "Add" button and
 *      wait for the DOM to settle,
 *   4. read the click's DOM cost, INP, Total Blocking Time and JS heap.
 *
 * Measurements come from the browser's own Performance APIs and the shared
 * devtools overlay (packages/devtools), which runs with every visual feature
 * off: it measures, it does not draw. Remote images are stubbed so a slow image
 * host cannot masquerade as a slow framework, and the apps' own telemetry POSTs
 * are blocked so audit browsers do not leak "live" rows into the dashboard.
 *
 * Every cell is "median (fastest–slowest)". Below the table, each metric gets an
 * ordering that only separates two apps when one's slowest run beats the
 * other's fastest (see stats.ts); "≈" means this run cannot tell them apart.
 * With --aa the first app is benched a second time as "<app>#2": the gap
 * between the two is what identical code scatters by on this machine.
 *
 * `pnpm bench` measures whatever is listening on the ports: normally dev
 * servers. `pnpm bench:prod` (--prod) needs those ports free: it builds every
 * app and starts its production server on the app's usual port, all of them up
 * at once so the rounds can interleave (an idle server costs next to nothing),
 * and stops them all at the end. Either way the APIs must be up
 * (`pnpm --filter api-rest dev`). Compare apps within one session; dev and prod
 * numbers are not comparable.
 */
import { chromium, type Browser } from "@playwright/test";
// Type-only: brings in the window.__techstoreDevtools declaration.
import type {} from "@techstore/devtools";
import type { PerformanceMetric } from "@techstore/types";
import type { ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { baseUrl, selectedApps, type TargetApp } from "../apps";
import { busyPorts, reachable, startProd, stopProd } from "../prod-servers";
import { cell, overhead, summarize, tierLine, tiers, type Summary } from "../stats";
import { stubRemoteImages } from "../stabilize";

const RUNS = Number(process.env.RUNS ?? 5);
const API_URL = process.env.API_URL ?? "http://localhost:3001";
const OUT_DIR = path.join(import.meta.dirname, "..", "bench-results");
const DEVTOOLS_KEY = "techstore-devtools:v1";
const ADD_BUTTON = /^add/i;
const QUIET_MS = 500;
const PROD = process.argv.includes("--prod");
const MODE = PROD ? "prod" : "dev";
const AA = process.argv.includes("--aa");
/** The plain-JS storefront (apps/web-vanilla): overhead columns are measured against it. */
const BASELINE = "vanilla";
const LOG_DIR = path.join(OUT_DIR, "logs");

type MetricName = PerformanceMetric["metricName"];
type Sample = Partial<Record<MetricName, number>>;

// window.__techstoreDevtools is declared by @techstore/devtools.
declare global {
  interface Window {
    liveSocket?: { isConnected(): boolean };
  }
}

/** Metrics that get an overlap verdict. CLS and JS heap are too coarse to rank. */
const RANKED: MetricName[] = ["FCP", "LCP", "ClickMutations", "ClickSettle", "INP", "TBT"];

/** Order and units for the printed table; also the order metrics are posted in. */
const COLUMNS: [MetricName, string][] = [
  ["TTFB", "ms"],
  ["FCP", "ms"],
  ["LCP", "ms"],
  ["CLS", ""],
  ["Load", "ms"],
  ["ClickMutations", ""],
  ["ClickSettle", "ms"],
  ["INP", "ms"],
  ["TBT", "ms"],
  ["JSHeap", "MB"],
];

/** framework id as the in-app tracker reports it: "web-react" -> "react". */
const frameworkOf = (app: TargetApp) => app.name.replace(/^web-/, "");

/**
 * Resolves once the page is idle: no long task AND no DOM mutation for
 * `quietMs` (or after `capMs`). Both matter: a click that lands behind startup
 * work (React dev mode's ~140ms long task) or beside a late async render (the
 * simulated TanStack Query cart resolving 500ms after mount) would count that
 * unrelated work as the click's cost.
 * Built as a string: tsx/esbuild wraps named inner functions in a `__name()`
 * helper that does not exist inside the page, so a closure would throw there.
 */
const waitForQuietMainThread = (quietMs: number, capMs: number) => `
  new Promise((resolve) => {
    let lastEnd = 0;
    for (const t of performance.getEntriesByType("longtask")) lastEnd = Math.max(lastEnd, t.startTime + t.duration);
    try {
      new PerformanceObserver((list) => {
        for (const t of list.getEntries()) lastEnd = Math.max(lastEnd, t.startTime + t.duration);
      }).observe({ type: "longtask" });
    } catch (e) { /* longtask unsupported: fall back to the time checks */ }
    let lastMutation = performance.now();
    new MutationObserver(() => { lastMutation = performance.now(); })
      .observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true });
    const start = performance.now();
    (function check() {
      const now = performance.now();
      const quiet = now - lastEnd >= ${quietMs} && now - lastMutation >= ${quietMs};
      if (quiet || now - start >= ${capMs}) resolve(undefined);
      else setTimeout(check, 50);
    })();
  })`;

async function measure(browser: Browser, app: TargetApp): Promise<Sample> {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
  });
  // Overlay on (it is off under automation by default) with every visual feature off.
  await context.addInitScript((key) => {
    localStorage.setItem(
      key,
      JSON.stringify({ open: false, highlight: false, hud: false, layoutShifts: false, lcp: false }),
    );
  }, DEVTOOLS_KEY);
  const page = await context.newPage();
  try {
    await stubRemoteImages(page);
    await page.route("**/telemetry", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );

    await page.goto(`${baseUrl(app)}/?devtools=1`, { waitUntil: "load", timeout: 60_000 });
    const add = page.getByRole("button", { name: ADD_BUTTON }).first();
    await add.waitFor({ state: "visible", timeout: 30_000 });
    // LiveView ignores clicks until its socket is up.
    await page.waitForFunction(() => !window.liveSocket || window.liveSocket.isConnected(), null, {
      timeout: 15_000,
    });
    await page.waitForTimeout(500); // let LCP and late layout shifts land
    // Click only once the page is idle, so "click cost" is the click's alone.
    await page.evaluate(waitForQuietMainThread(QUIET_MS, 10_000));

    const load = await page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0] as PerformanceNavigationTiming;
      const fcp = performance.getEntriesByName("first-contentful-paint")[0];
      const stats = window.__techstoreDevtools!.getStats();
      return {
        TTFB: nav.responseStart,
        DCL: nav.domContentLoadedEventEnd,
        Load: nav.loadEventEnd,
        FCP: fcp?.startTime,
        LCP: stats.lcp ?? undefined,
        CLS: stats.cls,
        before: JSON.stringify(stats.lastInteraction),
      };
    });

    await add.click();
    await page.waitForFunction(
      (prev) => {
        const li = window.__techstoreDevtools?.getStats().lastInteraction;
        return !!li && JSON.stringify(li) !== prev;
      },
      load.before,
      { timeout: 10_000 },
    );

    const after = await page.evaluate(() => window.__techstoreDevtools!.getStats());
    const { before: _before, ...loadMetrics } = load;
    return {
      ...loadMetrics,
      ClickMutations: after.lastInteraction?.mutations,
      ClickSettle: after.lastInteraction?.ms,
      INP: after.inp ?? undefined,
      TBT: after.tbt,
      JSHeap: after.heapMB ?? undefined,
    };
  } finally {
    await context.close();
  }
}

async function main() {
  const testSession = randomUUID();
  const apps = selectedApps();
  const live: TargetApp[] = [];
  const skipped: string[] = [];

  if (!(await reachable(`${API_URL}/products`))) {
    console.error(`The REST API is not answering at ${API_URL}; start it first: pnpm --filter api-rest dev`);
    process.exit(1);
  }

  if (PROD) {
    const busy = await busyPorts(apps);
    if (busy.length) {
      console.error(`--prod starts its own servers, but these ports are in use: ${busy.join(", ")}. Stop the dev servers first.`);
      process.exit(1);
    }
    live.push(...apps);
    await mkdir(LOG_DIR, { recursive: true });
  } else {
    for (const app of apps) {
      if (await reachable(baseUrl(app))) live.push(app);
      else skipped.push(`${app.name} (:${app.port} not responding)`);
    }
    if (live.length === 0) {
      console.error("No apps responding. Start them first, e.g. `pnpm dev:all`.");
      process.exit(1);
    }
  }

  const browser = await chromium.launch();
  const results: Record<string, Sample[]> = {};
  const failures: string[] = [];
  const servers = new Map<TargetApp, ChildProcess>();
  try {
    if (PROD) {
      for (const app of [...live]) {
        process.stdout.write(`  ${frameworkOf(app).padEnd(8)} building + starting...`);
        try {
          servers.set(app, await startProd(app, LOG_DIR));
          process.stdout.write(" up\n");
        } catch (err) {
          process.stdout.write(" failed\n");
          skipped.push(`${app.name}: ${(err as Error).message}`);
          live.splice(live.indexOf(app), 1);
        }
      }
    }

    // A subject is one column of results. With --aa the first app is a second
    // subject too, measured in the same rounds.
    const subjects = live.map((app) => ({ app, key: frameworkOf(app) }));
    if (AA && subjects.length) subjects.push({ app: subjects[0].app, key: `${subjects[0].key}#2` });
    for (const s of subjects) results[s.key] = [];

    console.log(`\nAudit session ${testSession} (${MODE}): ${subjects.length} subject(s) x ${RUNS} round(s)\n`);
    process.stdout.write("  warm-up ");
    for (const app of live) {
      await measure(browser, app).catch(() => {}); // compile-on-first-request / cold caches, discarded
      process.stdout.write(".");
    }
    process.stdout.write("\n");

    for (let r = 0; r < RUNS; r++) {
      process.stdout.write(`  round ${r + 1}/${RUNS} `);
      // Rotate the order every round, so no app always goes first or last.
      const order = subjects.map((_, i) => subjects[(i + r) % subjects.length]);
      for (const s of order) {
        try {
          results[s.key].push(await measure(browser, s.app));
          process.stdout.write(".");
        } catch (err) {
          process.stdout.write("x");
          failures.push(`${s.key} round ${r + 1}: ${(err as Error).message.split("\n")[0]}`);
        }
      }
      process.stdout.write("\n");
    }
  } finally {
    await browser.close();
    for (const [app, server] of servers) await stopProd(app, server);
  }

  // ------------------------------------------------------------- report
  const summaries: Record<string, Partial<Record<MetricName, Summary>>> = {};
  for (const [key, samples] of Object.entries(results)) {
    summaries[key] = Object.fromEntries(COLUMNS.map(([m]) => [m, summarize(samples.map((x) => x[m]))]));
  }
  const keys = Object.keys(results);
  const header = ["app", ...COLUMNS.map(([m, u]) => (u ? `${m} (${u})` : m))];
  const rows = keys.map((k) => [k, ...COLUMNS.map(([m]) => cell(summaries[k][m], m === "CLS"))]);
  const md = (rs: string[][]) => rs.map((r) => `| ${r.join(" | ")} |`).join("\n");
  const table = md([header, header.map(() => "---"), ...rows]);
  console.log(`\nMedian (fastest–slowest) over ${RUNS} round(s), ${MODE} builds:\n\n${table}\n`);

  // A/A subjects are noise measurements, not contenders: keep them out of the ordering.
  const contenders = keys.filter((k) => !k.includes("#"));
  const verdicts: Record<string, string> = {};
  console.log("Ordering that survives overlap (A < B only if every run of A beat every run of B; ≈ = cannot tell):");
  for (const m of RANKED) {
    const t = tiers(Object.fromEntries(contenders.map((k) => [k, summaries[k][m]])));
    verdicts[m] = tierLine(t);
    console.log(`  ${m.padEnd(15)} ${verdicts[m]}${t.length === 1 && contenders.length > 1 ? "   (no app separates)" : ""}`);
  }
  console.log("  INP comes from Chrome in 8 ms steps, so it rarely separates anything.\n");

  let noise: Record<string, number> | undefined;
  const aaKey = keys.find((k) => k.endsWith("#2"));
  if (aaKey) {
    const a = aaKey.replace(/#2$/, "");
    noise = {};
    const parts: string[] = [];
    for (const m of RANKED) {
      const [x, y] = [summaries[a][m], summaries[aaKey][m]];
      if (!x || !y) continue;
      noise[m] = Math.abs(x.median - y.median);
      parts.push(`${m} ${Math.round(noise[m] * 10) / 10}`);
    }
    console.log(`Noise floor (A/A: ${a} benched twice, gap between medians): ${parts.join(", ")}\n`);
  }

  let overheadTable: string | undefined;
  if (results[BASELINE]) {
    // ClickMutations counts MutationObserver records, not work: inserting a whole
    // subtree is one record, patching three text nodes is three. The baseline
    // patches, so it "loses" on records while doing less. Not a cost to subtract.
    const cols = RANKED.filter((m) => m !== "INP" && m !== "ClickMutations");
    const head = ["app", ...cols.map((m) => `${m} over ${BASELINE}`)];
    const body = contenders
      .filter((k) => k !== BASELINE)
      .map((k) => [k, ...cols.map((m) => overhead(summaries[k][m], summaries[BASELINE][m]))]);
    overheadTable = md([head, head.map(() => "---"), ...body]);
    console.log(`Overhead over the plain-JS baseline (median difference; ≈ = ranges overlap):\n\n${overheadTable}\n`);
  }

  if (failures.length) console.log(`Failed runs:\n  ${failures.join("\n  ")}\n`);
  if (skipped.length) console.log(`Skipped:\n  ${skipped.join("\n  ")}\n`);

  // ---------------------------------------------- persist and post
  // A/A duplicates are not frameworks: they stay in the file, out of the dashboard.
  const metrics: PerformanceMetric[] = Object.entries(results)
    .filter(([framework]) => !framework.includes("#"))
    .flatMap(([framework, samples]) =>
    samples.flatMap((s) =>
      COLUMNS.concat([["DCL", "ms"]])
        .filter(([m]) => s[m] !== undefined && Number.isFinite(s[m]))
        .map(([metricName]) => ({ framework, metricName, value: s[metricName]!, path: "/", testSession })),
    ),
  );

  if (metrics.length === 0) {
    console.error("Every run failed; nothing to save or post.");
    process.exit(1);
  }

  await mkdir(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, `${new Date().toISOString().replace(/[:.]/g, "-")}-${MODE}.json`);
  await writeFile(
    file,
    JSON.stringify(
      { testSession, mode: MODE, runs: RUNS, results, summaries, verdicts, noise, table, overheadTable },
      null,
      2,
    ),
  );
  console.log(`Saved ${path.relative(process.cwd(), file)}`);

  try {
    const res = await fetch(`${API_URL}/telemetry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(metrics),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
    console.log(
      `Posted ${metrics.length} metrics. Dashboard: http://localhost:4000/performance-dashboard` +
        ` (Test Session ${testSession})`,
    );
  } catch (err) {
    console.warn(`Could not post to ${API_URL}/telemetry (${(err as Error).message}); results are in the file above.`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
