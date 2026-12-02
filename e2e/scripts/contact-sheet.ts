/**
 * Builds a single tiled image of every app's home page, side by side.
 *
 * This is the eyeball layer, not a gate. The per-app baselines in tests/ answer
 * "did this app change"; this answers "do these still look like the same store",
 * which is a judgement call a pixel diff cannot make across styling engines.
 *
 *   pnpm contact-sheet                  # every app that responds
 *   APPS=web-react,web-phoenix pnpm contact-sheet
 *
 * Apps that are not running are skipped and reported, not fatal.
 */
import { chromium, type Browser } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { baseUrl, routeSlug, selectedApps, type TargetApp } from "../apps";
import { settle, stabilize } from "../stabilize";

const OUT_DIR = path.join(import.meta.dirname, "..", "contact-sheet");
const VIEWPORT = { width: 1280, height: 900 };

interface Shot {
  app: TargetApp;
  route: string;
  dataUri: string;
}

async function reachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    return res.status < 400;
  } catch {
    return false;
  }
}

async function capture(browser: Browser, app: TargetApp, route: string): Promise<Shot> {
  const context = await browser.newContext({
    viewport: VIEWPORT,
    deviceScaleFactor: 1,
    colorScheme: "light",
    timezoneId: "UTC",
    locale: "en-US",
  });
  const page = await context.newPage();
  try {
    await stabilize(page);
    await page.goto(`${baseUrl(app)}${route}`, { waitUntil: "domcontentloaded" });
    await settle(page);
    const buf = await page.screenshot({
      fullPage: false, // uniform tile height keeps the grid readable
      mask: (app.mask ?? []).map((s) => page.locator(s)),
    });
    await writeFile(path.join(OUT_DIR, `${app.name}-${routeSlug(route)}.png`), buf);
    return { app, route, dataUri: `data:image/png;base64,${buf.toString("base64")}` };
  } finally {
    await context.close();
  }
}

/** Renders the tiles as an HTML grid and screenshots that — no image library needed. */
async function composite(browser: Browser, shots: Shot[]): Promise<void> {
  const cols = Math.min(3, Math.max(1, shots.length));
  const cells = shots
    .map(
      (s) => `<figure>
        <img src="${s.dataUri}" width="${VIEWPORT.width}" height="${VIEWPORT.height}">
        <figcaption>${s.app.name}<span>:${s.app.port}${s.route}</span></figcaption>
      </figure>`,
    )
    .join("");

  const html = `<!doctype html><meta charset="utf-8"><style>
    body { margin: 0; padding: 24px; background: #fff; font: 14px ui-sans-serif, system-ui, sans-serif; }
    h1 { font-size: 18px; margin: 0 0 4px; }
    p.meta { color: #71717a; margin: 0 0 20px; font-size: 13px; }
    .grid { display: grid; grid-template-columns: repeat(${cols}, 1fr); gap: 20px; }
    figure { margin: 0; }
    img { width: 100%; height: auto; border: 1px solid #e4e4e7; border-radius: 6px; display: block; }
    figcaption { padding-top: 6px; font-weight: 600; }
    figcaption span { font-weight: 400; color: #71717a; font-family: ui-monospace, Menlo, monospace; font-size: 12px; }
  </style>
  <h1>TechStore — visual contact sheet</h1>
  <p class="meta">${shots.length} view(s) at ${VIEWPORT.width}x${VIEWPORT.height}. Product images stubbed for determinism.</p>
  <div class="grid">${cells}</div>`;

  const context = await browser.newContext({
    viewport: { width: cols * (VIEWPORT.width / 2) + 100, height: 1000 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  await page.setContent(html, { waitUntil: "load" });
  await page.screenshot({
    path: path.join(OUT_DIR, "contact-sheet.png"),
    fullPage: true,
  });
  await context.close();
}

async function main(): Promise<void> {
  await mkdir(OUT_DIR, { recursive: true });
  const apps = selectedApps();
  const browser = await chromium.launch();
  const shots: Shot[] = [];
  const skipped: string[] = [];

  try {
    for (const app of apps) {
      if (!(await reachable(baseUrl(app)))) {
        skipped.push(`${app.name} (:${app.port} not responding)`);
        continue;
      }
      for (const route of app.routes) {
        try {
          shots.push(await capture(browser, app, route));
          console.log(`  captured  ${app.name}${route}`);
        } catch (err) {
          skipped.push(`${app.name}${route} — ${err instanceof Error ? err.message : String(err)}`);
        }
      }
    }

    if (!shots.length) {
      console.error("\nNothing captured. Start the apps first (see e2e/README.md).");
      process.exitCode = 1;
      return;
    }

    await composite(browser, shots);
    console.log(`\nWrote ${path.join(OUT_DIR, "contact-sheet.png")} (${shots.length} view(s))`);
  } finally {
    await browser.close();
  }

  if (skipped.length) {
    console.log("\nSkipped:");
    for (const s of skipped) console.log(`  - ${s}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
