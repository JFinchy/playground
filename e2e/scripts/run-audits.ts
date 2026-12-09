/**
 * Automated audit runner: the same flow in every app, measured the same way,
 * posted to the Performance Dashboard as one test session.
 *
 *   pnpm bench                           # every app that responds, 5 runs each
 *   RUNS=10 APPS=web-react,web-solid pnpm bench
 *   pnpm bench:prod                      # production builds, one app at a time
 *
 * Per app: one untimed warm-up visit (dev servers compile on first request),
 * then RUNS cold runs, each in a fresh browser context:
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
 * `pnpm bench` measures whatever is listening on the ports: normally dev
 * servers. `pnpm bench:prod` (--prod) needs those ports free: for each app it
 * runs the production build, starts the production server on the app's usual
 * port, measures it, and stops it before the next app, so no two apps compete
 * for the CPU. Either way the APIs must be up (`pnpm --filter api-rest dev`).
 * Compare apps within one session; dev and prod numbers are not comparable.
 */
import { chromium, type Browser } from "@playwright/test";
// Type-only: brings in the window.__techstoreDevtools declaration.
import type {} from "@techstore/devtools";
import type { PerformanceMetric } from "@techstore/types";
import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { createWriteStream } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { baseUrl, selectedApps, type TargetApp } from "../apps";
import { stubRemoteImages } from "../stabilize";

const RUNS = Number(process.env.RUNS ?? 5);
const API_URL = process.env.API_URL ?? "http://localhost:3001";
const OUT_DIR = path.join(import.meta.dirname, "..", "bench-results");
const DEVTOOLS_KEY = "techstore-devtools:v1";
const ADD_BUTTON = /^add/i;
const QUIET_MS = 500;
const PROD = process.argv.includes("--prod");
const MODE = PROD ? "prod" : "dev";
const LOG_DIR = path.join(OUT_DIR, "logs");
const REPO_ROOT = path.resolve(import.meta.dirname, "..", "..");

type MetricName = PerformanceMetric["metricName"];
type Sample = Partial<Record<MetricName, number>>;

// window.__techstoreDevtools is declared by @techstore/devtools.
declare global {
  interface Window {
    liveSocket?: { isConnected(): boolean };
  }
}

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

async function reachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    return res.status < 400;
  } catch {
    return false;
  }
}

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

// ------------------------------------------------- production servers

/** Running prod servers, so Ctrl-C (or a crash) never leaves one on a port. */
const children = new Set<ChildProcess>();

function stopServer(child: ChildProcess) {
  children.delete(child);
  // detached: the child leads its own process group; signal the whole group
  // (pnpm -> vite, mix -> beam, ...), not just the shell.
  try {
    process.kill(-child.pid!, "SIGTERM");
  } catch {
    /* already gone */
  }
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    children.forEach(stopServer);
    process.exit(130);
  });
}

/** Runs `command` in the app's directory, output to a log file. */
function run(app: TargetApp, command: string, log: string, background: boolean): ChildProcess {
  const out = createWriteStream(log);
  const child = spawn(command, {
    cwd: path.join(REPO_ROOT, app.cwd),
    env: { ...process.env, ...app.prod.env, NODE_ENV: "production" },
    shell: true,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout!.pipe(out);
  child.stderr!.pipe(out);
  if (background) children.add(child);
  return child;
}

async function tail(file: string, lines = 15) {
  const text = await readFile(file, "utf8").catch(() => "");
  return text.trimEnd().split("\n").slice(-lines).join("\n");
}

/** Builds the app and starts its production server; resolves once it answers. */
async function startProd(app: TargetApp): Promise<ChildProcess> {
  const fw = frameworkOf(app);
  const buildLog = path.join(LOG_DIR, `${fw}-build.log`);
  const code = await new Promise<number | null>((resolve) =>
    run(app, app.prod.build, buildLog, false).on("exit", resolve),
  );
  if (code !== 0) {
    throw new Error(`build failed (exit ${code}); see ${path.relative(process.cwd(), buildLog)}:\n${await tail(buildLog)}`);
  }

  const serveLog = path.join(LOG_DIR, `${fw}-serve.log`);
  const server = run(app, app.prod.serve, serveLog, true);
  let exited = false;
  server.on("exit", () => (exited = true));
  const deadline = Date.now() + (app.startupMs ?? 120_000);
  while (!(await reachable(baseUrl(app)))) {
    if (exited || Date.now() > deadline) {
      stopServer(server);
      throw new Error(
        `server ${exited ? "exited" : "did not answer in time"}; see ${path.relative(process.cwd(), serveLog)}:\n${await tail(serveLog)}`,
      );
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return server;
}

async function stopProd(app: TargetApp, server: ChildProcess) {
  stopServer(server);
  // The next app's server must not find this one still on a port.
  const deadline = Date.now() + 15_000;
  while ((await reachable(baseUrl(app))) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
  }
}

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

function median(values: number[]): number | undefined {
  if (values.length === 0) return undefined;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

const fmt = (v: number | undefined, unit: string) =>
  v === undefined ? "–" : unit === "" && v < 1 ? v.toFixed(3) : `${Math.round(v * 10) / 10}`;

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
    const busy = [];
    for (const app of apps) if (await reachable(baseUrl(app))) busy.push(`${app.name} (:${app.port})`);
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

  console.log(`Audit session ${testSession} (${MODE}): ${live.length} app(s) x ${RUNS} run(s)\n`);
  const browser = await chromium.launch();
  const results: Record<string, Sample[]> = {};
  const failures: string[] = [];
  try {
    for (const app of live) {
      const fw = frameworkOf(app);
      let server: ChildProcess | undefined;
      if (PROD) {
        process.stdout.write(`  ${fw.padEnd(8)} building + starting...`);
        try {
          server = await startProd(app);
          process.stdout.write(" up\n");
        } catch (err) {
          process.stdout.write(" failed\n");
          skipped.push(`${app.name}: ${(err as Error).message}`);
          continue;
        }
      }
      results[fw] = [];
      process.stdout.write(`  ${fw.padEnd(8)} warm-up`);
      try {
        await measure(browser, app).catch(() => {}); // compile-on-first-request / cold caches, discarded
        for (let i = 0; i < RUNS; i++) {
          try {
            results[fw].push(await measure(browser, app));
            process.stdout.write(" .");
          } catch (err) {
            process.stdout.write(" x");
            failures.push(`${fw} run ${i + 1}: ${(err as Error).message.split("\n")[0]}`);
          }
        }
      } finally {
        process.stdout.write("\n");
        if (server) await stopProd(app, server);
      }
    }
  } finally {
    await browser.close();
  }

  // ------------------------------------------------------------- report
  const header = ["app", ...COLUMNS.map(([m, u]) => (u ? `${m} (${u})` : m))];
  const rows = Object.entries(results).map(([fw, samples]) => [
    fw,
    ...COLUMNS.map(([m, u]) =>
      fmt(median(samples.map((s) => s[m]).filter((v): v is number => v !== undefined)), u),
    ),
  ]);
  const table = [header, header.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
  console.log(`\nMedians over ${RUNS} run(s), ${MODE} builds:\n\n${table}\n`);
  if (failures.length) console.log(`Failed runs:\n  ${failures.join("\n  ")}\n`);
  if (skipped.length) console.log(`Skipped:\n  ${skipped.join("\n  ")}\n`);

  // ---------------------------------------------- persist and post
  const metrics: PerformanceMetric[] = Object.entries(results).flatMap(([framework, samples]) =>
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
  await writeFile(file, JSON.stringify({ testSession, mode: MODE, runs: RUNS, results, table }, null, 2));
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
