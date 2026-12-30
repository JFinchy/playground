/**
 * Frame-based metrics, the ones every app can report. `pnpm bench` reads the
 * DOM (MutationObserver, LCP, button roles), which a canvas app does not have.
 * These read only what reaches the screen, so DOM and canvas apps are measured
 * the same way:
 *
 *   products on screen: navigation start -> first frame with a blue Add button
 *   click to frame:     press on Add -> first frame with the cart badge
 *
 *   pnpm bench:frames                        # production builds of every app
 *   APPS=web-vanilla,web-gpui RUNS=3 pnpm bench:frames
 *
 * Frames come from Chrome's screencast, so both are quantised to its frame
 * interval (about 8 ms here). Needs api-rest up, on :3001 or wherever `API_URL`
 * says. The apps' telemetry POSTs are blocked, as in `pnpm bench`.
 *
 * The press is dispatched from inside the page. An automated mouse press makes
 * headless Chromium hold a DOM page's next frame for about 40 ms, which a
 * canvas app that cancels `pointerdown` never pays.
 */
import { chromium, type Browser, type CDPSession } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { PNG } from "pngjs";
import { apiArgs } from "../app-api";
import { APPS, baseUrl, CANVAS_APPS, type TargetApp } from "../apps";
import { busyPorts, startProd, stopProd } from "../prod-servers";
import { FIRST_ADD, GPU_ARGS, VIEWPORT } from "../screen";
import { cell, summarize, tierLine, tiers } from "../stats";
import { stubRemoteImages } from "../stabilize";

const OUT_DIR = path.join(import.meta.dirname, "..", "bench-results");
const API_URL = process.env.API_URL ?? "http://localhost:3001";
const RUNS = Number(process.env.RUNS ?? 7);
/** Screencast frames are scaled by this: cheaper to encode, plenty to find a button in. */
const SCALE = 0.25;

type Box = { x: number; y: number; width: number; height: number };
/** Inside the first Add button, clear of its white label. */
const ADD_FACE: Box = { x: 236, y: 402, width: 8, height: 8 };
/**
 * The right end of the header, where the cart badge is: React and Solid show a
 * render counter after the cart button, so theirs sits about 64px further left.
 */
const BADGE: Box = { x: 1150, y: 6, width: 118, height: 32 };

const isBlue = (r: number, g: number, b: number) => b > 200 && r < 90 && g < 140;
const isRed = (r: number, g: number, b: number) => r > 200 && g < 110 && b < 110;

/** Press and release at a point, the same events for every app; returns when. */
const PRESS = `((x, y) => {
  const target = document.elementFromPoint(x, y);
  const init = { bubbles: true, cancelable: true, composed: true, view: window, clientX: x, clientY: y,
    button: 0, pointerId: 1, pointerType: "mouse", isPrimary: true };
  const at = performance.timeOrigin + performance.now();
  target.dispatchEvent(new PointerEvent("pointerdown", { ...init, buttons: 1 }));
  target.dispatchEvent(new MouseEvent("mousedown", { ...init, buttons: 1 }));
  target.dispatchEvent(new PointerEvent("pointerup", init));
  target.dispatchEvent(new MouseEvent("mouseup", init));
  target.dispatchEvent(new MouseEvent("click", init));
  return at;
})(${FIRST_ADD.x}, ${FIRST_ADD.y})`;

interface Frame {
  /** Epoch ms. */
  at: number;
  png: Buffer;
}

function shows(frame: Frame, box: Box, colour: (r: number, g: number, b: number) => boolean): boolean {
  const { data, width, height } = PNG.sync.read(frame.png);
  for (let y = Math.floor(box.y * SCALE); y < Math.min(height, Math.ceil((box.y + box.height) * SCALE)); y++) {
    for (let x = Math.floor(box.x * SCALE); x < Math.min(width, Math.ceil((box.x + box.width) * SCALE)); x++) {
      const i = (y * width + x) * 4;
      if (colour(data[i], data[i + 1], data[i + 2])) return true;
    }
  }
  return false;
}

async function record(cdp: CDPSession): Promise<Frame[]> {
  const frames: Frame[] = [];
  cdp.on("Page.screencastFrame", ({ data, metadata, sessionId }) => {
    frames.push({ at: metadata.timestamp! * 1000, png: Buffer.from(data, "base64") });
    cdp.send("Page.screencastFrameAck", { sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", {
    format: "png",
    maxWidth: VIEWPORT.width * SCALE,
    maxHeight: VIEWPORT.height * SCALE,
  });
  return frames;
}

/** The first frame from `from` on that matches, once it arrives. */
async function firstFrame(frames: Frame[], match: (f: Frame) => boolean, what: string): Promise<Frame> {
  const deadline = Date.now() + 30_000;
  for (let i = 0; ; i++) {
    while (i >= frames.length) {
      if (Date.now() > deadline) throw new Error(`no frame showed ${what}`);
      await new Promise((r) => setTimeout(r, 10));
    }
    if (match(frames[i])) return frames[i];
  }
}

interface Sample {
  products: number;
  click: number;
}

async function measure(browser: Browser, app: TargetApp): Promise<Sample> {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1, colorScheme: "light" });
  try {
    const page = await context.newPage();
    await stubRemoteImages(page);
    await page.route("**/telemetry", (route) =>
      route.request().method() === "POST" ? route.abort() : route.continue(),
    );
    const frames = await record(await context.newCDPSession(page));
    await page.goto(baseUrl(app), { waitUntil: "commit" });
    const painted = await firstFrame(frames, (f) => shows(f, ADD_FACE, isBlue), "the products");
    const start = await page.evaluate(() => performance.timeOrigin);

    // Server-rendered apps paint their buttons before they can be clicked.
    await page.waitForLoadState("networkidle");
    await page.waitForTimeout(1000);
    if (frames.length && shows(frames[frames.length - 1], BADGE, isRed)) {
      throw new Error("the cart badge is showing before any click");
    }
    // A real pointer, so hover styles (and GPUI's hit test) are settled first.
    await page.mouse.move(FIRST_ADD.x, FIRST_ADD.y);
    await page.waitForTimeout(800);
    const seen = frames.length;
    const pressed = (await page.evaluate(PRESS)) as number;
    const badge = await firstFrame(frames, (f) => frames.indexOf(f) >= seen && shows(f, BADGE, isRed), "the cart badge");
    return { products: painted.at - start, click: badge.at - pressed };
  } catch (err) {
    // Say which app, and keep what was on screen.
    const file = path.join(OUT_DIR, "logs", `frames-${app.name}-failure.png`);
    await context.pages()[0]?.screenshot({ path: file }).catch(() => {});
    throw new Error(`${app.name}: ${(err as Error).message} (screen: ${path.relative(process.cwd(), file)})`);
  } finally {
    await context.close();
  }
}

function selected(): TargetApp[] {
  const all = [...APPS, ...CANVAS_APPS];
  const only = process.env.APPS?.split(",").map((s) => s.trim()).filter(Boolean);
  if (!only?.length) return all;
  const unknown = only.filter((n) => !all.some((a) => a.name === n));
  if (unknown.length) throw new Error(`Unknown app: ${unknown.join(", ")}. Known: ${all.map((a) => a.name).join(", ")}`);
  return all.filter((a) => only.includes(a.name));
}

async function main() {
  if (!Number.isInteger(RUNS) || RUNS < 1) throw new Error("RUNS must be a positive integer.");
  const api = await fetch(`${API_URL}/products`).catch(() => null);
  if (!api?.ok) throw new Error(`The REST API is not answering at ${API_URL}; start it: pnpm --filter api-rest dev`);
  const apps = selected();
  const busy = await busyPorts(apps);
  if (busy.length) throw new Error(`Ports in use: ${busy.join(", ")}`);

  const logDir = path.join(OUT_DIR, "logs");
  await mkdir(logDir, { recursive: true });
  const servers = [];
  const results: Record<string, Sample[]> = {};
  const browser = await chromium.launch({ args: [...GPU_ARGS, ...apiArgs(API_URL)] });
  try {
    for (const app of apps) {
      process.stdout.write(`  ${app.name}: building + starting...`);
      servers.push({ app, child: await startProd(app, logDir) });
      process.stdout.write(" up\n");
    }
    // A first visit per app, so Next.js and Phoenix compile or warm up untimed.
    for (const app of apps) await measure(browser, app);
    for (let r = 0; r < RUNS; r++) {
      process.stdout.write(`  round ${r + 1}/${RUNS} `);
      for (let i = 0; i < apps.length; i++) {
        const app = apps[(i + r) % apps.length];
        (results[app.name] ??= []).push(await measure(browser, app));
        process.stdout.write(".");
      }
      process.stdout.write("\n");
    }
  } finally {
    await browser.close();
    for (const { app, child } of servers) await stopProd(app, child);
  }

  const sum = (name: string, m: keyof Sample) => summarize(results[name].map((s) => s[m]));
  console.log(`\n| app | products on screen (ms) | click to frame (ms) |\n| --- | ---: | ---: |`);
  for (const app of apps) console.log(`| ${app.name} | ${cell(sum(app.name, "products"))} | ${cell(sum(app.name, "click"))} |`);
  const verdict = (m: keyof Sample) => tierLine(tiers(Object.fromEntries(apps.map((a) => [a.name, sum(a.name, m)]))));
  console.log(`\nproducts on screen: ${verdict("products")}\nclick to frame: ${verdict("click")}`);

  const file = path.join(OUT_DIR, `${new Date().toISOString().replace(/[:.]/g, "-")}-frames.json`);
  await writeFile(file, JSON.stringify({ runs: RUNS, results }, null, 2));
  console.log(`\nSaved ${path.relative(process.cwd(), file)}`);
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exitCode = 1;
});
