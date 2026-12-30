/**
 * The style lab: one storefront, one styling engine per build (apps/style-lab).
 *
 *   pnpm style-lab --check            # every engine must render what Tailwind renders (CI)
 *   pnpm style-lab                    # that, then bytes, build time, HMR and runtime cost
 *   ENGINES=panda,emotion RUNS=3 COUNTS=50 pnpm style-lab
 *
 * The DOM is the same under every engine, so the check compares every computed
 * property of every element, on the home page, the open cart, a hovered button
 * and a product page, at two widths, and then the pixels. Needs api-rest up.
 */
import { writeFileSync } from "node:fs";
import { chromium, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { promisify } from "node:util";
import { gzipSync } from "node:zlib";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import type { TargetApp } from "../apps";
import { busyPorts, onInterrupt, reachable, startProd, stopProd } from "../prod-servers";
import { cell, summarize, tierLine, tiers } from "../stats";
import { stubRemoteImages } from "../stabilize";
import { apiArgs } from "../app-api";

const exec = promisify(execFile);
const LAB = path.resolve(import.meta.dirname, "../../apps/style-lab");
const OUT_DIR = path.join(import.meta.dirname, "..", "bench-results");
const LOG_DIR = path.join(OUT_DIR, "logs");
const API_URL = process.env.API_URL ?? "http://localhost:3001";
const CHECK_ONLY = process.argv.includes("--check");
const RUNS = Number(process.env.RUNS ?? 7);
const BUILD_RUNS = 3;
const COUNTS = (process.env.COUNTS ?? "50,5000").split(",").map(Number);
const BASE = "tailwind";
const DEV_PORT = 4009;

interface Engine {
  name: string;
  app: TargetApp;
}

async function engines(): Promise<Engine[]> {
  const all = JSON.parse(await readFile(path.join(LAB, "engines.json"), "utf8")) as string[];
  const only = process.env.ENGINES?.split(",").map((s) => s.trim()).filter(Boolean);
  const unknown = only?.filter((n) => !all.includes(n)) ?? [];
  if (unknown.length) throw new Error(`Unknown engine: ${unknown.join(", ")}. Known: ${all.join(", ")}`);
  // Tailwind is the reference, so it always runs, and first.
  return all
    .filter((name) => !only || name === BASE || only.includes(name))
    .map((name) => {
      const port = 4010 + all.indexOf(name);
      return {
        name,
        app: {
          name: `style-${name}`,
          port,
          cwd: "apps/style-lab",
          command: "",
          routes: ["/"],
          prod: {
            build: "pnpm exec vite build",
            serve: `pnpm exec vite preview --outDir dist/${name} --port ${port} --strictPort`,
            env: { ENGINE: name },
          },
        },
      };
    });
}

const url = (engine: Engine, query = "") => `http://localhost:${engine.app.port}/${query}`;
const addButtons = (page: Page) => page.getByRole("button", { name: "Add", exact: true });

async function open(context: BrowserContext, target: string, count = 50) {
  // tsx wraps named functions in `__name()`, which the page does not have.
  await context.addInitScript("globalThis.__name = (fn) => fn;");
  const page = await context.newPage();
  await stubRemoteImages(page);
  await page.goto(target, { waitUntil: "commit" });
  await page.waitForFunction(
    (n) => [...document.querySelectorAll("button")].filter((b) => b.textContent === "Add").length === n,
    count,
    { timeout: 60_000 },
  );
  return page;
}

// ------------------------------------------------------------------ parity

type Snapshot = { styles: Record<string, string>[]; tags: string[]; png: Buffer };

async function snapshot(page: Page): Promise<Snapshot> {
  await page.waitForTimeout(450); // longest transition is 300ms
  const { styles, tags } = await page.evaluate(() => {
    const elements = [document.documentElement, document.body, ...document.body.querySelectorAll("*")];
    // Minifiers rewrite oklch() as hex, so colours are compared as the sRGB they paint.
    const canvas = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const painted = new Map<string, string>();
    const srgb = (color: string) => {
      let out = painted.get(color);
      if (!out) {
        canvas.clearRect(0, 0, 1, 1);
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        painted.set(color, (out = `srgb[${canvas.getImageData(0, 0, 1, 1).data.join(" ")}]`));
      }
      return out;
    };
    return {
      tags: elements.map((e) => `${e.tagName.toLowerCase()} "${(e.textContent ?? "").slice(0, 24)}"`),
      styles: elements.map((element) => {
        const computed = getComputedStyle(element);
        const out: Record<string, string> = {};
        for (const property of computed) {
          if (property.startsWith("--")) continue;
          // Legacy flexbox aliases that prefixers add; they do nothing on `display: flex`.
          if (/^-webkit-box-(align|pack|flex|direction)$/.test(property)) continue;
          out[property] = computed
            .getPropertyValue(property)
            // Utility engines compose shadows and transition lists through
            // variables that leave inert entries behind.
            .replace(/rgba\(0, 0, 0, 0\) 0px 0px 0px 0px(, )?/g, "")
            .replace(/(, )?--tw-[a-z-]+/g, "")
            .replace(/, $/, "")
            .replace(/\b(?:rgba?|oklch|oklab|lch|lab|color)\([^()]*\)/g, srgb);
        }
        return out;
      }),
    };
  });
  return { styles, tags, png: await page.screenshot() };
}

async function states(browser: Browser, engine: Engine, width: number): Promise<Record<string, Snapshot>> {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  try {
    const page = await open(context, url(engine));
    await page.waitForLoadState("networkidle");
    const out: Record<string, Snapshot> = { home: await snapshot(page) };
    await addButtons(page).nth(1).hover();
    out.hover = await snapshot(page);
    await addButtons(page).nth(0).click();
    await addButtons(page).nth(1).click();
    await page.getByRole("button", { name: "Open cart" }).click();
    await page.mouse.move(0, 0);
    out.cart = await snapshot(page);
    await page.getByRole("button", { name: "Close" }).click();
    await page.locator('a[href^="/product/"]').first().click();
    await page.getByRole("button", { name: "Add to Cart" }).waitFor();
    await page.mouse.move(0, 0);
    out.detail = await snapshot(page);
    return out;
  } finally {
    await context.close();
  }
}

/** Equal, allowing each painted colour channel to be off by 2 in 255. */
function same(a: string, b: string): boolean {
  if (a === b) return true;
  const colour = /srgb\[([\d ]+)\]/g;
  if (a.replace(colour, "#") !== b.replace(colour, "#")) return false;
  const channels = (v: string) => [...v.matchAll(colour)].flatMap((m) => m[1].split(" ").map(Number));
  const other = channels(b);
  return channels(a).every((n, i) => Math.abs(n - other[i]) <= 2);
}

function differences(expected: Snapshot, actual: Snapshot): string[] {
  if (expected.tags.length !== actual.tags.length) {
    return [`${actual.tags.length} elements, expected ${expected.tags.length}`];
  }
  const out: string[] = [];
  expected.styles.forEach((want, i) => {
    for (const [property, value] of Object.entries(want)) {
      const got = actual.styles[i][property];
      if (!same(value, got ?? "")) out.push(`${expected.tags[i]}: ${property} is ${got}, Tailwind has ${value}`);
    }
  });
  const a = PNG.sync.read(expected.png);
  const b = PNG.sync.read(actual.png);
  const pixels = pixelmatch(a.data, b.data, undefined, a.width, a.height, { threshold: 0.1 });
  if (pixels) out.push(`${pixels} pixels differ`);
  return out;
}

async function parity(browser: Browser, all: Engine[]) {
  const base = all.find((e) => e.name === BASE)!;
  const failed: string[] = [];
  for (const width of [1280, 700]) {
    const want = await states(browser, base, width);
    for (const engine of all.filter((e) => e !== base)) {
      const got = await states(browser, engine, width);
      const diff = Object.keys(want).flatMap((state) => differences(want[state], got[state]).map((d) => `${state}: ${d}`));
      console.log(`  ${diff.length ? "FAIL" : "ok  "}  ${engine.name} @${width}${diff.length ? ` (${diff.length})` : ""}`);
      if (diff.length) {
        failed.push(`${engine.name} @${width}`);
        const unique = [...new Set(diff)];
        console.log(unique.slice(0, 12).map((d) => `          ${d}`).join("\n"));
      }
    }
  }
  if (failed.length) throw new Error(`Engines that differ from ${BASE}: ${failed.join(", ")}`);
  console.log(`\nStyle parity passed: ${all.length} engines, every computed property and pixel.\n`);
}

// ------------------------------------------------------------------- bench

interface Sample {
  cssKB: number;
  jsKB: number;
  fcp: number;
  productsPaint: number;
  tbt: number;
  rules: number;
  addRecalc: number;
  openRecalc: number;
  injected: number;
}

const countRules = `(() => {
  const walk = (list) => [...list].reduce((n, r) => n + (r.cssRules ? walk(r.cssRules) : 0) + (r.style ? 1 : 0), 0);
  return [...document.styleSheets].reduce((n, sheet) => n + walk(sheet.cssRules), 0);
})()`;

async function measure(browser: Browser, engine: Engine, count: number): Promise<Sample> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  try {
    await context.addInitScript(`
      window.__tbt = 0;
      new PerformanceObserver((list) => {
        for (const t of list.getEntries()) window.__tbt += Math.max(0, t.duration - 50);
      }).observe({ type: "longtask", buffered: true });
    `);
    const page = await context.newPage();
    const bytes: Record<"stylesheet" | "script", Promise<number>[]> = { stylesheet: [], script: [] };
    page.on("response", (res) => {
      const type = res.request().resourceType();
      if (type === "stylesheet" || type === "script") bytes[type].push(res.body().then((b) => gzipSync(b).length));
    });
    await stubRemoteImages(page);
    await page.goto(url(engine, `?count=${count}`), { waitUntil: "commit" });
    await page.waitForFunction(
      (n) => [...document.querySelectorAll("button")].filter((b) => b.textContent === "Add").length === n,
      count,
      { timeout: 60_000 },
    );
    const productsPaint = await page.evaluate(
      () => new Promise<number>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(performance.now())))),
    );
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(500);
    const load = await page.evaluate(() => ({
      fcp: performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? NaN,
      tbt: (window as unknown as { __tbt: number }).__tbt,
    }));
    const rules = (await page.evaluate(countRules)) as number;

    const cdp = await context.newCDPSession(page);
    await cdp.send("Performance.enable");
    const recalcMs = async () => {
      const { metrics } = await cdp.send("Performance.getMetrics");
      return metrics.find((m) => m.name === "RecalcStyleDuration")!.value * 1000;
    };
    /** Style recalculation caused by one interaction, transitions included. */
    const cost = async (act: () => Promise<unknown>) => {
      const before = await recalcMs();
      await act();
      await page.waitForTimeout(500);
      return (await recalcMs()) - before;
    };
    // element.click() in the page: no pointer, so no hover styles in the figure.
    const click = (selector: string) => () => page.$eval(selector, (b) => (b as HTMLButtonElement).click());
    const add = await page.getByRole("button", { name: "Add", exact: true }).first().elementHandle();
    const addRecalc = await cost(() => add!.evaluate((b) => (b as HTMLButtonElement).click()));
    const openRecalc = await cost(click('button[aria-label="Open cart"]'));
    const injected = ((await page.evaluate(countRules)) as number) - rules;
    const total = async (list: Promise<number>[]) => (await Promise.all(list)).reduce((a, b) => a + b, 0) / 1024;
    return {
      cssKB: await total(bytes.stylesheet),
      jsKB: await total(bytes.script),
      ...load,
      productsPaint,
      rules,
      addRecalc,
      openRecalc,
      injected,
    };
  } finally {
    await context.close();
  }
}

/** Wall time of one production build, including Panda's codegen. */
async function buildMs(engine: Engine): Promise<number> {
  const options = { cwd: LAB, env: { ...process.env, ENGINE: engine.name, NODE_ENV: "production" } };
  const start = performance.now();
  if (engine.name === "panda") await exec("pnpm", ["codegen"], options);
  await exec("pnpm", ["exec", "vite", "build", "--logLevel", "silent"], options);
  return performance.now() - start;
}

/** Where to change the logo's letter spacing for each engine, and how. */
function edit(engine: string): { file: string; from: string; to: string } {
  if (engine === "tailwind" || engine === "unocss") {
    return { file: "src/engines/utility-classes.ts", from: "tracking-tight", to: "tracking-widest" };
  }
  const file = {
    panda: "panda/styles.ts",
    "vanilla-extract": "vanilla-extract/styles.css.ts",
    stylex: "stylex/styles.ts",
    "css-modules": "css-modules/styles.module.css",
    plain: "plain/styles.css",
    emotion: "emotion/styles.ts",
  }[engine]!;
  return { file: `src/engines/${file}`, from: "-0.025em", to: "0.1em" };
}

/** Saving a style edit until the dev server has it on screen. */
async function hmrMs(browser: Browser, engine: Engine): Promise<number[]> {
  const { file, from, to } = edit(engine.name);
  const target = path.join(LAB, file);
  const original = await readFile(target, "utf8");
  if (!original.includes(from)) throw new Error(`${file} has no ${from} to edit`);
  const dev: TargetApp = {
    ...engine.app,
    name: `style-${engine.name}-dev`,
    port: DEV_PORT,
    prod: { build: "true", serve: "pnpm exec vite", env: { ENGINE: engine.name, NODE_ENV: "development" } },
  };
  const server = await startProd(dev, LOG_DIR);
  const context = await browser.newContext();
  const restore = () => writeFile(target, original);
  // Ctrl-C skips the `finally` below; the edit must not stay in the source tree.
  const forget = onInterrupt(() => writeFileSync(target, original));
  try {
    const page = await open(context, `http://localhost:${DEV_PORT}/`);
    const spacing = () => page.evaluate(() => getComputedStyle(document.querySelector("h1")!).letterSpacing);
    const until = async (done: (v: string) => boolean) => {
      const deadline = Date.now() + 20_000;
      // A full reload destroys the context mid-read; that just means "not yet".
      while (!done(await spacing().catch(() => ""))) {
        if (Date.now() > deadline) throw new Error(`${engine.name}: the edit never reached the page`);
        await new Promise((r) => setTimeout(r, 10));
      }
    };
    const before = await spacing();
    // Survives a hot update, not a reload: a reload's time is not an HMR time.
    await page.evaluate(() => Object.assign(window, { notReloaded: true }));
    const samples: number[] = [];
    for (let i = 0; i < BUILD_RUNS; i++) {
      await page.waitForTimeout(1000);
      const start = performance.now();
      await writeFile(target, original.replace(from, to));
      await until((v) => v !== "" && v !== before);
      samples.push(performance.now() - start);
      await page.waitForTimeout(1000);
      await restore();
      await until((v) => v === before);
    }
    if (!(await page.evaluate(() => "notReloaded" in window))) throw new Error(`${engine.name}: the page reloaded instead of hot-updating`);
    return samples;
  } finally {
    await restore();
    forget();
    await context.close();
    await stopProd(dev, server);
  }
}

async function bench(browser: Browser, all: Engine[]) {
  const results: Record<string, Sample[]> = {};
  for (let r = 0; r < RUNS; r++) {
    process.stdout.write(`  round ${r + 1}/${RUNS} `);
    for (let i = 0; i < all.length; i++) {
      const engine = all[(i + r) % all.length];
      for (const count of COUNTS) {
        (results[`${engine.name}@${count}`] ??= []).push(await measure(browser, engine, count));
        process.stdout.write(".");
      }
    }
    process.stdout.write("\n");
  }

  const builds: Record<string, number[]> = {};
  process.stdout.write("  build times ");
  for (let r = 0; r < BUILD_RUNS; r++) {
    for (const engine of all) (builds[engine.name] ??= []).push(await buildMs(engine));
    process.stdout.write(".");
  }
  process.stdout.write("\n  hmr ");
  const hmr: Record<string, number[]> = {};
  for (const engine of all) {
    hmr[engine.name] = await hmrMs(browser, engine);
    process.stdout.write(".");
  }
  process.stdout.write("\n");

  const table = (head: string[], rows: string[][]) =>
    [head, head.map(() => "---"), ...rows].map((r) => `| ${r.join(" | ")} |`).join("\n");
  const sum = (key: string, m: keyof Sample) => summarize(results[key].map((s) => s[m]));
  const reports: string[] = [];
  const verdicts: Record<string, string> = {};
  const first = COUNTS[0];

  reports.push(
    "What each build ships, and what it costs to make:\n\n" +
      table(
        ["engine", "CSS (KB gzip)", "JS (KB gzip)", `CSS rules @${first}`, "rules added at runtime", "build (ms)", "HMR (ms)"],
        all.map((e) => [
          e.name,
          cell(sum(`${e.name}@${first}`, "cssKB")),
          cell(sum(`${e.name}@${first}`, "jsKB")),
          cell(sum(`${e.name}@${first}`, "rules")),
          cell(sum(`${e.name}@${first}`, "injected")),
          cell(summarize(builds[e.name])),
          cell(summarize(hmr[e.name])),
        ]),
      ),
  );
  const timings: [keyof Sample, string][] = [
    ["fcp", "FCP (ms)"],
    ["productsPaint", "products painted (ms)"],
    ["tbt", "TBT (ms)"],
    ["addRecalc", "style recalc on Add (ms)"],
    ["openRecalc", "style recalc on cart open (ms)"],
  ];
  for (const count of COUNTS) {
    reports.push(
      `${count.toLocaleString("en-US")} cards, median (fastest–slowest) of ${RUNS}:\n\n` +
        table(
          ["engine", ...timings.map(([, label]) => label)],
          all.map((e) => [e.name, ...timings.map(([m]) => cell(sum(`${e.name}@${count}`, m)))]),
        ),
    );
    for (const [m, label] of timings) {
      verdicts[`${m}@${count}`] = tierLine(tiers(Object.fromEntries(all.map((e) => [e.name, sum(`${e.name}@${count}`, m)]))));
      reports.push(`${label}: ${verdicts[`${m}@${count}`]}`);
    }
  }
  console.log(`\n${reports.join("\n\n")}\n`);

  const file = path.join(OUT_DIR, `${new Date().toISOString().replace(/[:.]/g, "-")}-style-lab.json`);
  await writeFile(file, JSON.stringify({ runs: RUNS, counts: COUNTS, results, builds, hmr, verdicts, reports }, null, 2));
  console.log(`Saved ${path.relative(process.cwd(), file)}`);
}

async function main() {
  if (!Number.isInteger(RUNS) || RUNS < 1) throw new Error("RUNS must be a positive integer.");
  if (!(await reachable(`${API_URL}/products`))) {
    throw new Error(`The REST API is not answering at ${API_URL}; start it: pnpm --filter api-rest dev`);
  }
  const all = await engines();
  const busy = await busyPorts([...all.map((e) => e.app), { ...all[0].app, name: "dev server", port: DEV_PORT }]);
  if (busy.length) throw new Error(`Ports in use: ${busy.join(", ")}`);

  await mkdir(LOG_DIR, { recursive: true });
  await exec("pnpm", ["codegen"], { cwd: LAB });
  const servers = [];
  const browser = await chromium.launch({ args: apiArgs(API_URL) });
  try {
    for (const engine of all) servers.push({ engine, child: await startProd(engine.app, LOG_DIR) });
    await parity(browser, all);
    if (!CHECK_ONLY) await bench(browser, all);
  } finally {
    await browser.close();
    for (const { engine, child } of servers) await stopProd(engine.app, child);
  }
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exitCode = 1;
});
