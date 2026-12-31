/**
 * Automated audit runner: the same flow in every app, measured the same way,
 * posted to the Performance Dashboard as one test session.
 *
 *   pnpm bench                           # every app that responds, 5 runs each
 *   RUNS=10 APPS=web-react,web-solid pnpm bench
 *   pnpm bench:prod                      # production builds
 *   pnpm bench:prod --scaling            # every app at 50 / 500 / 5,000 cards + log–log SVG
 *   COUNTS=50,1000 RUNS=3 pnpm bench:prod --scaling
 *   pnpm bench --aa                      # also bench the first app twice: the noise floor
 *   pnpm bench:prod --strategies         # web-react once per cart store, plus render counts
 *   STRATEGIES=context,xstate pnpm bench:prod --strategies
 *
 * Per app: one untimed warm-up visit (dev servers compile on first request).
 * Then RUNS rounds; each round visits every subject once. Ordinary audits rotate
 * the order; scaling audits use seeded independent permutations so app/count
 * order is not preserved across rounds. Each visit is a fresh browser context:
 *   1. load "/", assert the requested card count, and record ProductsPaint
 *      after the committed grid has had a following paint,
 *   2. read secondary Web Vitals (TTFB, FCP, DCL, Load, LCP, CLS),
 *   3. require an idle page, click the first "Add" button and wait for the DOM
 *      to settle (a capped quiet window or click is a failed sample),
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
 * other's fastest (see stats.ts); "≈" means the line does not order them.
 * With --aa the first app is benched a second time as "<app>#2": the gap
 * between the two is what identical code scatters by on this machine.
 *
 * `pnpm bench` measures whatever is listening on the ports: normally dev
 * servers. `pnpm bench:prod` (--prod) needs those ports free: it builds every
 * app and starts its production server on the app's usual port, all of them up
 * at once so the rounds can interleave (an idle server costs next to nothing),
 * and stops them all at the end. Either way the APIs must be up
 * (`pnpm --filter api-rest dev`); `API_URL` names one on another port, and the
 * pages' own calls follow it (app-api.ts). Compare apps within one session; dev and prod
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
import { apiArgs } from "../app-api";
import { baseUrl, selectedApps, type TargetApp } from "../apps";
import { busyPorts, reachable, startProd, stopProd } from "../prod-servers";
import { countRenders, type RenderCounts } from "../react-renders";
import { selectedStrategies, type Strategy } from "../strategies";
import { anySeparate, cell, overhead, summarize, tierLine, tiers, type Summary } from "../stats";
import { scalingReport, type ScalingReport } from "../scaling";
import { stubRemoteImages } from "../stabilize";

const RUNS = Number(process.env.RUNS ?? 5);
const API_URL = process.env.API_URL ?? "http://localhost:3001";
const OUT_DIR = path.join(import.meta.dirname, "..", "bench-results");
const DEVTOOLS_KEY = "techstore-devtools:v1";
const ADD_BUTTON = /^add/i;
const QUIET_MS = 500;
const PROD = process.argv.includes("--prod");
const SCALING = process.argv.includes("--scaling");
const COUNTS = SCALING
  ? (process.env.COUNTS ?? "50,500,5000").split(",").map(Number).sort((a, b) => a - b)
  : [];
const MODE = `${PROD ? "prod" : "dev"}${SCALING ? "-scaling" : ""}${process.argv.includes("--strategies") ? "-strategies" : ""}`;
const AA = process.argv.includes("--aa");
/** web-react once per cart store (see apps/web-react/src/cart). */
const STRATEGY_MODE = process.argv.includes("--strategies");
/** The plain-JS storefront (apps/web-vanilla): overhead columns are measured against it. */
const BASELINE = "vanilla";
const LOG_DIR = path.join(OUT_DIR, "logs");

type MetricName = PerformanceMetric["metricName"];
type Sample = Partial<Record<MetricName, number>>;
interface Subject {
  app: TargetApp;
  key: string;
  count?: number;
  strategy?: Strategy;
}

/** A failed click still carries any load/render metrics captured before it. */
class MeasureError extends Error {
  constructor(message: string, readonly sample: Sample) {
    super(message);
  }
}

// window.__techstoreDevtools is declared by @techstore/devtools.
declare global {
  interface Window {
    liveSocket?: { isConnected(): boolean };
  }
}

/** Metrics that get an overlap verdict. CLS and JS heap are too coarse to rank. */
const RANKED: MetricName[] = ["ProductsPaint", "ClickMutations", "ClickSettle", "INP", "TBT"];

/** Order and units for the printed table; also the order metrics are posted in. */
const COLUMNS: [MetricName, string][] = [
  ["TTFB", "ms"],
  ["FCP", "ms"],
  ["LCP", "ms"],
  ["ProductsPaint", "ms"],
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
const SCALING_ORDER_SEED = Number(process.env.SCALING_ORDER_SEED ?? 0x20_24_12_10);

/** Reproducible, independent app/count permutations for each scaling round. */
function subjectOrder(subjects: Subject[], round: number): Subject[] {
  if (!SCALING) return subjects.map((_, i) => subjects[(i + round) % subjects.length]);
  const order = [...subjects];
  let state = (SCALING_ORDER_SEED + Math.imul(round + 1, 0x9e3779b1)) >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296;
  };
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

/**
 * Resolves once the page is idle: no long task AND no DOM mutation for
 * `quietMs`; reaching `capMs` resolves false and fails the visit. Both matter:
 * a click that lands behind startup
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
      if (quiet) resolve(true);
      else if (now - start >= ${capMs}) resolve(false);
      else setTimeout(check, 50);
    })();
  })`;

async function measure(browser: Browser, { app, count, strategy }: Subject): Promise<Sample> {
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
  const sample: Sample = {};
  try {
    await stubRemoteImages(page);
    await page.route("**/telemetry", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );

    const query = `devtools=1${count === undefined ? "" : `&count=${count}`}${strategy ? `&strategy=${strategy}` : ""}`;
    // Commit navigation before observing the grid. Waiting for Load here would
    // include SSR resources but miss CSR grid work that happens after Load.
    await page.goto(`${baseUrl(app)}/?${query}`, { waitUntil: "commit", timeout: 120_000 });
    const add = page.getByRole("button", { name: ADD_BUTTON }).first();
    if (count === undefined) {
      await add.waitFor({ state: "visible", timeout: 30_000 });
    } else {
      // One Add button belongs to every product card. An app that ignores or
      // misparses ?count=N must fail, not silently benchmark its default page.
      await page.waitForFunction(
        (expected) => {
          const adds = [...document.querySelectorAll("button")].filter((button) =>
            /^add$/i.test(button.textContent?.trim() ?? ""),
          );
          const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href^="/product/"]')];
          const hrefs = links.map((link) => link.getAttribute("href"));
          const validLinks =
            links.length === expected * 2 &&
            hrefs.every((href) => /^\/product\/[0-9a-f-]{36}$/.test(href ?? ""));
          const repeatsOriginalIDs =
            expected <= 50 ||
            new Set(hrefs).size === new Set(hrefs.slice(0, 100)).size;
          return adds.length === expected && validLinks && repeatsOriginalIDs;
        },
        count,
        { timeout: 30_000 },
      );
    }
    // The second rAF runs after a paint that can include the committed grid.
    // Unlike Load or LCP, this milestone means the same thing for SSR and CSR.
    sample.ProductsPaint = await page.evaluate(
      () =>
        new Promise<number>((resolve) => {
          requestAnimationFrame(() =>
            requestAnimationFrame(() => {
              performance.clearMarks("techstore:products-painted");
              performance.mark("techstore:products-painted");
              resolve(performance.getEntriesByName("techstore:products-painted").at(-1)!.startTime);
            }),
          );
        }),
    );
    // ProductsPaint is intentionally captured before Load. The traditional
    // Web Vitals remain secondary and are collected after the same Load event.
    await page.waitForLoadState("load", { timeout: 120_000 });
    // LiveView ignores clicks until its socket is up.
    await page.waitForFunction(() => !window.liveSocket || window.liveSocket.isConnected(), null, {
      timeout: 15_000 },
    );
    await page.waitForTimeout(500); // let LCP and late layout shifts land
    // Click only once the page is idle, so "click cost" is the click's alone.
    const idle = await page.evaluate(waitForQuietMainThread(QUIET_MS, 10_000));
    if (!idle) throw new Error("page did not become idle within 10s");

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
    const { before, ...loadMetrics } = load;
    Object.assign(sample, loadMetrics);

    const cartBefore = await page.evaluate(() => {
      const counts = [...document.querySelectorAll('button[aria-label="Open cart"] span')]
        .map((badge) => Number(badge.textContent?.trim()))
        .filter(Number.isFinite);
      return Math.max(0, ...counts);
    });
    await add.click();
    await page.waitForFunction(
      (prev) => {
        const li = window.__techstoreDevtools?.getStats().lastInteraction;
        return !!li && JSON.stringify(li) !== prev;
      },
      before,
      { timeout: 10_000 },
    );

    // A click with no real cart effect is not a successful benchmark sample.
    await page.waitForFunction(
      (previous) => {
        const counts = [...document.querySelectorAll('button[aria-label="Open cart"] span')]
          .map((badge) => Number(badge.textContent?.trim()))
          .filter(Number.isFinite);
        return Math.max(0, ...counts) > previous;
      },
      cartBefore,
      { timeout: 10_000 },
    );
    const after = await page.evaluate(() => window.__techstoreDevtools!.getStats());
    if (after.lastInteraction?.settled !== true) {
      throw new Error("click DOM mutations did not settle within the 3s cap");
    }
    return {
      ...sample,
      ClickMutations: after.lastInteraction.mutations,
      ClickSettle: after.lastInteraction.ms,
      INP: after.inp ?? undefined,
      TBT: after.tbt,
      JSHeap: after.heapMB ?? undefined,
    };
  } catch (err) {
    throw new MeasureError(err instanceof Error ? err.message : String(err), sample);
  } finally {
    await context.close();
  }
}

async function main() {
  if (!Number.isInteger(RUNS) || RUNS < 1) {
    console.error("RUNS must be a positive integer.");
    process.exit(1);
  }
  if (AA && SCALING) {
    console.error("--aa measures the default page only; run it without --scaling.");
    process.exit(1);
  }
  if (STRATEGY_MODE && (SCALING || AA)) {
    console.error("--strategies runs on its own, without --scaling or --aa.");
    process.exit(1);
  }
  if (
    SCALING &&
    (!COUNTS.length ||
      new Set(COUNTS).size !== COUNTS.length ||
      COUNTS.some((count) => !Number.isInteger(count) || count < 1 || count > 5_000))
  ) {
    console.error("COUNTS must be unique integers from 1 to 5,000 (for example COUNTS=50,500,5000).");
    process.exit(1);
  }

  if (
    SCALING &&
    (!Number.isInteger(SCALING_ORDER_SEED) || SCALING_ORDER_SEED < 0 || SCALING_ORDER_SEED > 0xff_ff_ff_ff)
  ) {
    console.error("SCALING_ORDER_SEED must be an unsigned 32-bit integer.");
    process.exit(1);
  }

  const testSession = randomUUID();
  const apps = selectedApps().filter((a) => !STRATEGY_MODE || a.name === "web-react");
  const strategies = STRATEGY_MODE ? selectedStrategies() : [];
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

  const browser = await chromium.launch({ args: apiArgs(API_URL) });
  const results: Record<string, Sample[]> = {};
  const failures: string[] = [];
  const warmupFailures: string[] = [];
  const servers = new Map<TargetApp, ChildProcess>();
  const renders: Record<string, RenderCounts[]> = {};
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
    const subjects: Subject[] = live.flatMap((app): Subject[] =>
      STRATEGY_MODE
        ? strategies.map((strategy) => ({ app, strategy, key: `${frameworkOf(app)}:${strategy}` }))
        : SCALING
        ? COUNTS.map((count) => ({ app, count, key: `${frameworkOf(app)}@${count}` }))
        : [{ app, key: frameworkOf(app) }],
    );
    if (AA && subjects.length) subjects.push({ app: subjects[0].app, key: `${subjects[0].key}#2` });
    for (const s of subjects) results[s.key] = [];

    console.log(
      `\nAudit session ${testSession} (${MODE}): ${subjects.length} subject(s) x ${RUNS} round(s)${SCALING ? `; counts ${COUNTS.join(", ")}` : ""}\n`,
    );
    process.stdout.write("  warm-up ");
    for (const subject of subjects) {
      // Cold caches are discarded, but a failed card-count assertion is visible.
      await measure(browser, subject).catch((err) => {
        warmupFailures.push(`${subject.key}: ${(err as Error).message.split("\n")[0]}`);
      });
      process.stdout.write(".");
    }
    process.stdout.write("\n");

    for (let r = 0; r < RUNS; r++) {
      process.stdout.write(`  round ${r + 1}/${RUNS} `);
      const order = subjectOrder(subjects, r);
      for (const s of order) {
        try {
          results[s.key].push(await measure(browser, s));
          process.stdout.write(".");
        } catch (err) {
          process.stdout.write("x");
          // In scaling mode every attempted round keeps its slot. Partial samples
          // retain successful load/render metrics; empty slots censor later steps.
          if (SCALING) results[s.key].push(err instanceof MeasureError ? err.sample : {});
          failures.push(`${s.key} round ${r + 1}: ${(err as Error).message.split("\n")[0]}`);
        }
      }
      process.stdout.write("\n");
    }

    // Render counts and script bytes come from untimed visits of their own.
    if (STRATEGY_MODE) {
      for (let r = 0; r < RUNS; r++) {
        process.stdout.write(`  renders ${r + 1}/${RUNS} `);
        for (const s of subjectOrder(subjects, r)) {
          try {
            (renders[s.key] ??= []).push(await countRenders(browser, `${baseUrl(s.app)}/?strategy=${s.strategy}`));
            process.stdout.write(".");
          } catch (err) {
            process.stdout.write("x");
            failures.push(`${s.key} renders ${r + 1}: ${(err as Error).message.split("\n")[0]}`);
          }
        }
        process.stdout.write("\n");
      }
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
  const rows = keys.map((k) => [
    k,
    ...COLUMNS.map(([m]) => {
      const value = cell(summaries[k][m], m === "CLS");
      return SCALING ? `${value} [n=${summaries[k][m]?.n ?? 0}]` : value;
    }),
  ]);
  const md = (rs: string[][]) => rs.map((r) => `| ${r.join(" | ")} |`).join("\n");
  const table = md([header, header.map(() => "---"), ...rows]);
  console.log(`\nMedian (fastest–slowest) over ${RUNS} round(s), ${MODE} builds:\n\n${table}\n`);

  // A/A subjects are noise measurements, not contenders: keep them out of the ordering.
  const contenders = keys.filter((k) => !k.includes("#"));
  const verdicts: Record<string, string> = {};
  console.log("Ordering that survives overlap (A < B only if every run of A beat every run of B; ≈ = not ordered by this line):");
  if (SCALING) {
    for (const count of COUNTS) {
      const atCount = contenders.filter((key) => key.endsWith(`@${count}`));
      console.log(`\n  ${count.toLocaleString("en-US")} cards:`);
      for (const m of RANKED) {
        const complete = atCount.filter((key) => summaries[key][m]?.n === RUNS);
        const incomplete = atCount.filter((key) => !complete.includes(key));
        const t = tiers(
          Object.fromEntries(complete.map((k) => [k.replace(`@${count}`, ""), summaries[k][m]])),
        );
        const exclusion = incomplete.length
          ? ` (excluded incomplete: ${incomplete.map((k) => `${k.replace(`@${count}`, "")} n=${summaries[k][m]?.n ?? 0}/${RUNS}`).join(", ")})`
          : "";
        verdicts[`${m}@${count}`] = `${tierLine(t)}${exclusion}`;
        console.log(
          `    ${m.padEnd(15)} ${verdicts[`${m}@${count}`]}${complete.length > 1 && !anySeparate(Object.fromEntries(complete.map((k) => [k, summaries[k][m]]))) ? "   (no app separates)" : ""}`,
        );
      }
    }
  } else {
    for (const m of RANKED) {
      const t = tiers(Object.fromEntries(contenders.map((k) => [k, summaries[k][m]])));
      verdicts[m] = tierLine(t);
      console.log(`  ${m.padEnd(15)} ${verdicts[m]}${contenders.length > 1 && !anySeparate(Object.fromEntries(contenders.map((k) => [k, summaries[k][m]]))) ? "   (no app separates)" : ""}`);
    }
  }
  console.log("\n  INP comes from Chrome in 8 ms steps, so it rarely separates anything.\n");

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

  let renderTable: string | undefined;
  if (STRATEGY_MODE) {
    const cols: [keyof RenderCounts, string][] = [
      ["addRenders", "renders per Add"],
      ["addCommits", "commits per Add"],
      ["tickRenders", "renders per tick"],
      ["tickCommits", "commits per tick"],
      ["jsGzipKB", "page JS (KB gzip)"],
    ];
    const head = ["store", ...cols.map(([, label]) => label)];
    const body = Object.entries(renders).map(([k, runs]) => [
      k,
      ...cols.map(([col]) => cell(summarize(runs.map((x) => x[col])))),
    ]);
    renderTable = md([head, head.map(() => "---"), ...body]);
    console.log(`React work per cart store:\n\n${renderTable}\n`);
  }

  let scaling: ScalingReport | undefined;
  if (SCALING) {
    scaling = scalingReport(summaries, results, COUNTS, RUNS);
    console.log(`Scaling exponents (empirical cost ∝ N^exponent; 1.00 = linear):\n\n${scaling.table}\n`);
  }

  if (warmupFailures.length) console.log(`Warm-up failures:\n  ${warmupFailures.join("\n  ")}\n`);
  if (failures.length) console.log(`Failed runs:\n  ${failures.join("\n  ")}\n`);
  if (skipped.length) console.log(`Skipped:\n  ${skipped.join("\n  ")}\n`);

  // ---------------------------------------------- persist and post
  // A/A duplicates are not frameworks: they stay in the file, out of the dashboard.
  const metrics: PerformanceMetric[] = Object.entries(results)
    // Store variants would be averaged into "react" on the dashboard: file only.
    .filter(([key]) => !key.includes("#") && !key.includes(":"))
    .flatMap(([key, samples]) => {
      const framework = key.split("@")[0];
      const metricPath = SCALING ? `/?count=${key.slice(key.lastIndexOf("@") + 1)}` : "/";
      return samples.flatMap((s) =>
        COLUMNS.concat([["DCL", "ms"]])
          .filter(([m]) => s[m] !== undefined && Number.isFinite(s[m]))
          .map(([metricName]) => ({ framework, metricName, value: s[metricName]!, path: metricPath, testSession })),
      );
    });

  if (metrics.length === 0 && !STRATEGY_MODE) {
    console.error("Every run failed; nothing to save or post.");
    process.exit(1);
  }

  await mkdir(OUT_DIR, { recursive: true });
  const file = path.join(OUT_DIR, `${new Date().toISOString().replace(/[:.]/g, "-")}-${MODE}.json`);
  await writeFile(
    file,
    JSON.stringify(
      {
        testSession,
        mode: MODE,
        runs: RUNS,
        counts: SCALING ? COUNTS : undefined,
        scalingOrderSeed: SCALING ? SCALING_ORDER_SEED : undefined,
        warmupFailures,
        failures,
        skipped,
        results,
        summaries,
        verdicts,
        noise,
        table,
        overheadTable,
        renders: STRATEGY_MODE ? renders : undefined,
        renderTable,
        scalingExponents: scaling?.exponents,
      },
      null,
      2,
    ),
  );
  console.log(`Saved ${path.relative(process.cwd(), file)}`);
  if (scaling) {
    const chart = file.replace(/\.json$/, ".svg");
    await writeFile(chart, scaling.svg);
    console.log(`Saved ${path.relative(process.cwd(), chart)}`);
  }

  // The REST API uses Express's default 100 KB JSON limit. A full scaling
  // session is larger than that, so post bounded batches from the same session.
  if (!metrics.length) return;
  const TELEMETRY_BATCH_SIZE = 400;
  let postedMetrics = 0;
  try {
    for (let start = 0; start < metrics.length; start += TELEMETRY_BATCH_SIZE) {
      const batch = metrics.slice(start, start + TELEMETRY_BATCH_SIZE);
      const res = await fetch(`${API_URL}/telemetry`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(batch),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${await res.text()}`);
      postedMetrics += batch.length;
    }
    console.log(
      `Posted ${postedMetrics} metrics. Dashboard: http://localhost:4000/performance-dashboard` +
        ` (Test Session ${testSession})`,
    );
  } catch (err) {
    console.warn(
      `Could not post to ${API_URL}/telemetry after ${postedMetrics}/${metrics.length} metrics (${(err as Error).message}); results are in the file above.`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
