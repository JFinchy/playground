/**
 * Pixel-only parity for canvas apps. `pnpm parity` compares computed styles and
 * then pixels; a canvas app has no styles to read, and its own text rasteriser
 * (and font) differ from the browser's at nearly every glyph.
 *
 *   pnpm parity:canvas            # build + serve web-vanilla and web-gpui, write a report
 *   pnpm parity:canvas --check    # exit 1 if a page differs more than allowed
 *
 * So both screenshots are averaged in 8x8 blocks before comparing: glyph shapes
 * wash out, while a moved, resized, missing or recoloured element does not. The
 * reference is web-vanilla, on the home page, the open cart and a product page.
 * Needs api-rest up. Not in CI: it needs a GPU adapter and a release build.
 */
import { chromium, type Browser } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PNG } from "pngjs";
import { APPS, baseUrl, CANVAS_APPS, type TargetApp } from "../apps";
import { busyPorts, startProd, stopProd } from "../prod-servers";
import { FIRST_ADD, GPU_ARGS, OPEN_CART, still, VIEWPORT } from "../screen";
import { stubRemoteImages } from "../stabilize";
import { apiArgs } from "../app-api";

const OUT_DIR = path.join(import.meta.dirname, "..", "parity-report", "canvas");
const CHECK = process.argv.includes("--check");
const API_URL = process.env.API_URL ?? "http://localhost:3001";
const BLOCK = 8;
/** A block differs when any channel of its average is off by more than this. */
const CHANNEL = 24;
/** Share of blocks allowed to differ, per page. Text alone reaches 0.9%; a line 13px out of place, 2.4%. */
const MAX_RATIO = Number(process.env.CANVAS_MAX_BLOCKS ?? 0.015);

const PAGES = ["home", "cart", "product"] as const;
type PageName = (typeof PAGES)[number];

async function capture(browser: Browser, app: TargetApp, productId: string): Promise<Record<PageName, Buffer>> {
  const shot = async (route: string, act?: "cart") => {
    const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, colorScheme: "light" });
    try {
      const page = await context.newPage();
      await stubRemoteImages(page);
      await page.goto(`${baseUrl(app)}${route}`);
      const loaded = await still(page);
      if (!act) return loaded;
      await page.mouse.click(FIRST_ADD.x, FIRST_ADD.y);
      await page.waitForTimeout(300);
      await page.mouse.click(OPEN_CART.x, OPEN_CART.y);
      await page.mouse.move(2, VIEWPORT.height - 2);
      // The countdown ticks every second, so the drawer never holds still.
      await page.waitForTimeout(1200);
      return await page.screenshot();
    } finally {
      await context.close();
    }
  };
  return { home: await shot("/"), cart: await shot("/", "cart"), product: await shot(`/product/${productId}`) };
}

/** Which 8x8 blocks of the reference differ, and a picture of them in red. */
function compare(expected: Buffer, actual: Buffer) {
  const [a, b] = [PNG.sync.read(expected), PNG.sync.read(actual)];
  const diff = new PNG({ width: a.width, height: a.height });
  a.data.copy(diff.data);
  let bad = 0;
  let total = 0;
  for (let top = 0; top < a.height; top += BLOCK) {
    for (let left = 0; left < a.width; left += BLOCK) {
      const sums = [0, 0, 0];
      const offsets: number[] = [];
      for (let y = top; y < Math.min(top + BLOCK, a.height); y++) {
        for (let x = left; x < Math.min(left + BLOCK, a.width); x++) {
          const i = (y * a.width + x) * 4;
          offsets.push(i);
          for (let c = 0; c < 3; c++) sums[c] += a.data[i + c] - b.data[i + c];
        }
      }
      total++;
      if (sums.every((s) => Math.abs(s) / offsets.length <= CHANNEL)) continue;
      bad++;
      for (const i of offsets) {
        diff.data[i] = 220;
        diff.data[i + 1] = Math.round(diff.data[i + 1] / 3);
        diff.data[i + 2] = Math.round(diff.data[i + 2] / 3);
      }
    }
  }
  return { ratio: bad / total, png: PNG.sync.write(diff) };
}

async function main() {
  const reference = APPS.find((a) => a.name === "web-vanilla")!;
  const apps = [reference, ...CANVAS_APPS];
  const res = await fetch(`${API_URL}/products`).catch(() => null);
  if (!res?.ok) throw new Error(`The REST API is not answering at ${API_URL}; start it: pnpm --filter api-rest dev`);
  const [{ id }] = (await res.json()) as { id: string }[];
  const busy = await busyPorts(apps);
  if (busy.length) throw new Error(`Ports in use: ${busy.join(", ")}`);

  const logDir = path.join(OUT_DIR, "logs");
  await mkdir(logDir, { recursive: true });
  const servers = [];
  const shots: Record<string, Record<PageName, Buffer>> = {};
  const browser = await chromium.launch({ args: [...GPU_ARGS, ...apiArgs(API_URL)] });
  try {
    for (const app of apps) {
      process.stdout.write(`  ${app.name}: building + starting...`);
      servers.push({ app, child: await startProd(app, logDir) });
      process.stdout.write(" up\n");
    }
    for (const app of apps) shots[app.name] = await capture(browser, app, id);
  } finally {
    await browser.close();
    for (const { app, child } of servers) await stopProd(app, child);
  }

  const failed: string[] = [];
  const figures: string[] = [];
  console.log(`\n| app | page | blocks that differ from ${reference.name} |\n| --- | --- | ---: |`);
  for (const app of CANVAS_APPS) {
    for (const page of PAGES) {
      const { ratio, png } = compare(shots[reference.name][page], shots[app.name][page]);
      console.log(`| ${app.name} | ${page} | ${(ratio * 100).toFixed(1)}% |`);
      if (ratio > MAX_RATIO) failed.push(`${app.name} ${page}`);
      const files = [`${reference.name}-${page}.png`, `${app.name}-${page}.png`, `${app.name}-${page}-diff.png`];
      for (const [i, data] of [shots[reference.name][page], shots[app.name][page], png].entries()) {
        await writeFile(path.join(OUT_DIR, files[i]), data);
      }
      figures.push(
        `<h2>${app.name}, ${page}: ${(ratio * 100).toFixed(1)}% of blocks differ</h2><div>${files.map((f) => `<img src="${f}" alt="${f}">`).join("")}</div>`,
      );
    }
  }
  await writeFile(
    path.join(OUT_DIR, "index.html"),
    `<!doctype html><meta charset="utf-8"><title>Canvas parity</title><style>body{font:14px system-ui;margin:24px}div{display:flex;gap:8px}img{width:33%;border:1px solid #ddd}</style><h1>Canvas parity</h1><p>Reference, canvas app, differing blocks.</p>${figures.join("")}`,
  );
  console.log(`\nReport: ${path.relative(process.cwd(), path.join(OUT_DIR, "index.html"))} (allowed: ${MAX_RATIO * 100}%)`);
  if (CHECK && failed.length) throw new Error(`Canvas parity failed: ${failed.join(", ")}`);
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exitCode = 1;
});
