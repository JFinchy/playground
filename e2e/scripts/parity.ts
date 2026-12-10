/**
 * Cross-app visual parity: do the six storefronts look like the same store?
 *
 *   pnpm parity                        # every app that responds; writes parity-report/
 *   APPS=web-react,web-solid pnpm parity
 *   PARITY_REF=web-next pnpm parity    # diff pixels against a chosen app
 *   pnpm parity --check                # exit 1 on any difference
 *   pnpm parity --prod --check         # build + serve every app first (what CI runs)
 *
 * Three checks per app, on the home page and on the first product's detail page,
 * at 1280x900 with remote images stubbed:
 *
 * 1. Styles: computed styles of the parts every storefront shares (page, header,
 *    logo, product card, image, title, price, Add button, grid). Each value is
 *    compared with the majority across the apps, so no single app has to be
 *    declared correct: a value only one or two apps use is the odd one out.
 *    Colors are compared as rendered RGB, so oklch (Tailwind 4) and rgb (UnoCSS)
 *    spellings of the same color agree.
 * 2. Content: how many products, and in what order.
 * 3. Pixels: the first screen of each page diffed against a reference app (the
 *    one closest to the majority, unless PARITY_REF says otherwise), with a diff
 *    image.
 *
 * Detail-page keys are prefixed `detail.`.
 *
 * All six apps style with Tailwind-compatible utilities (Tailwind 4, UnoCSS,
 * Tailwind + daisyUI), so close-to-identical output is a reachable target.
 */
import { chromium, type Browser, type Page } from "@playwright/test";
import type { ChildProcess } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";
import { baseUrl, selectedApps, type TargetApp } from "../apps";
import { busyPorts, reachable, startProd, stopProd } from "../prod-servers";
import { settle, stabilize } from "../stabilize";

const OUT_DIR = path.join(import.meta.dirname, "..", "parity-report");
const VIEWPORT = { width: 1280, height: 900 };
const CHECK = process.argv.includes("--check");
const PROD = process.argv.includes("--prod");
const MAX_PIXEL_RATIO = Number(process.env.PARITY_MAX_PIXELS ?? 0.02);
/** Two colors this close (RGB distance) render the same to the eye. */
const COLOR_TOLERANCE = 6;
/** Sizes within this many px count as equal (sub-pixel rounding, font metrics). */
const PX_TOLERANCE = 2;
/** Shown in the report but meant to differ: each app names its framework in the logo. */
const INFO_ONLY = new Set(["logo.text"]);

type Value = string | number | null;
type Probe = Record<string, Value> & { "products.names": string };

declare global {
  interface Window {
    liveSocket?: { isConnected(): boolean };
  }
}

/**
 * Runs in the page. Built as a string: tsx/esbuild wraps named functions in a
 * `__name()` helper that does not exist inside the page.
 */
const HELPERS = `
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  const rgb = (color) => {
    if (!color) return null;
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = "#000";
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
    if (a === 0) return "transparent";
    return a === 255 ? "rgb(" + r + "," + g + "," + b + ")" : "rgba(" + r + "," + g + "," + b + "," + (a / 255).toFixed(2) + ")";
  };
  const COLOR_FN = /(oklch|oklab|rgba?|hsla?|lab|lch|color)\\([^)]*\\)|#[0-9a-f]{3,8}\\b/gi;
  // Drop transparent placeholder layers (Tailwind/UnoCSS ring and shadow vars).
  const shadow = (s) => {
    if (!s || s === "none") return "none";
    const layers = s.split(/,(?![^(]*\\))/).map((l) => l.trim().replace(COLOR_FN, (c) => rgb(c)));
    const real = layers.filter((l) => !l.startsWith("transparent") && !/^rgba\\(0,0,0,0\\.00\\)/.test(l));
    return real.length ? real.join(", ") : "none";
  };
  const border = (cs) =>
    parseFloat(cs.borderTopWidth) === 0 || cs.borderTopStyle === "none"
      ? "none"
      : cs.borderTopWidth + " " + cs.borderTopStyle + " " + rgb(cs.borderTopColor);
  const bgOf = (el) => {
    for (let e = el; e; e = e.parentElement) {
      const c = rgb(getComputedStyle(e).backgroundColor);
      if (c && c !== "transparent") return c;
    }
    return "rgb(255,255,255)";
  };
  const ownText = (el) =>
    [...el.childNodes].filter((n) => n.nodeType === 3).map((n) => n.textContent).join("").trim();
  const font = (el) => {
    if (!el) return {};
    const cs = getComputedStyle(el);
    return { size: parseFloat(cs.fontSize), weight: Number(cs.fontWeight), color: rgb(cs.color),
      family: cs.fontFamily.split(",")[0].replace(/["']/g, "").trim().toLowerCase() };
  };
  const box = (el) => el ? el.getBoundingClientRect() : null;

  const out = {};
  const put = (k, v) => { out[k] = v === undefined ? null : v; };
`;

const PROBE = `(() => {${HELPERS}

  // Page background: what is visible at the left edge, halfway down.
  put("page.background", bgOf(document.elementFromPoint(2, innerHeight / 2) ?? document.body));

  const header = document.querySelector("header, [role=banner]");
  const hcs = header && getComputedStyle(header);
  put("header.height", header ? Math.round(box(header).height) : null);
  put("header.background", header ? bgOf(header) : null);
  put("header.border", hcs ? border(hcs) : null);
  put("header.shadow", hcs ? shadow(hcs.boxShadow) : null);

  const logo = header && [...header.querySelectorAll("*")].find((e) => /^techstore/i.test(ownText(e)));
  const lf = font(logo);
  put("logo.size", lf.size); put("logo.weight", lf.weight); put("logo.color", lf.color);
  put("logo.text", logo ? (logo.textContent || "").replace(/\\s+/g, " ").trim() : null);

  const adds = [...document.querySelectorAll("button, [role=button]")].filter((b) =>
    /^add/i.test((b.getAttribute("aria-label") || b.textContent || "").trim()) && b.getClientRects().length);
  const cardOf = (b) => {
    for (let e = b.parentElement; e && e !== document.body; e = e.parentElement) {
      if (e.querySelector("img") && e.getBoundingClientRect().width < 700) return e;
    }
    return null;
  };
  const cards = adds.map(cardOf).filter(Boolean);
  const card = cards[0];
  const ccs = card && getComputedStyle(card);
  const cb = box(card);
  put("card.width", cb ? Math.round(cb.width) : null);
  put("card.height", cb ? Math.round(cb.height) : null);
  put("card.background", card ? bgOf(card) : null);
  put("card.radius", ccs ? parseFloat(ccs.borderTopLeftRadius) : null);
  put("card.border", ccs ? border(ccs) : null);
  put("card.shadow", ccs ? shadow(ccs.boxShadow) : null);

  const img = card && card.querySelector("img");
  const ib = box(img);
  put("image.width", ib ? Math.round(ib.width) : null);
  put("image.height", ib ? Math.round(ib.height) : null);
  put("image.radius", img ? parseFloat(getComputedStyle(img).borderTopLeftRadius) : null);

  const texts = (c) => c ? [...c.querySelectorAll("*")].filter((e) => !e.closest("button") && ownText(e)) : [];
  const titleOf = (c) => texts(c).find((e) => !/^\\$/.test(ownText(e)));
  const title = titleOf(card);
  const tf = font(title);
  put("title.size", tf.size); put("title.weight", tf.weight); put("title.color", tf.color); put("title.font", tf.family);
  const price = texts(card).find((e) => /^\\$\\s?[\\d,.]+/.test(ownText(e)));
  const pf = font(price);
  put("price.size", pf.size); put("price.weight", pf.weight); put("price.color", pf.color);

  const add = adds[0];
  const acs = add && getComputedStyle(add);
  const ab = box(add);
  put("add.width", ab ? Math.round(ab.width) : null);
  put("add.height", ab ? Math.round(ab.height) : null);
  put("add.background", add ? bgOf(add) : null);
  put("add.color", acs ? rgb(acs.color) : null);
  put("add.radius", acs ? parseFloat(acs.borderTopLeftRadius) : null);
  put("add.size", acs ? parseFloat(acs.fontSize) : null);
  put("add.weight", acs ? Number(acs.fontWeight) : null);
  put("add.text", add ? (add.textContent || "").replace(/\\s+/g, " ").trim() : null);

  const rows = cards.map(box);
  const firstRow = rows.filter((r) => Math.abs(r.top - rows[0].top) < 3);
  put("grid.columns", rows.length ? firstRow.length : null);
  put("grid.gap", firstRow.length > 1 ? Math.round(firstRow[1].left - firstRow[0].right) : null);
  put("grid.left", rows.length ? Math.round(rows[0].left) : null);
  put("grid.top", rows.length ? Math.round(rows[0].top + scrollY) : null);

  put("products.count", cards.length);
  put("products.names", cards.slice(0, 8).map((c) => ownText(titleOf(c) || c)).join(" | "));
  return out;
})()`;

/** The detail page: the panel, back link, title, price, image, strategy note and Add to Cart. */
const DETAIL_PROBE = `(() => {${HELPERS}
  const h1 = document.querySelector("main h1");
  let panel = h1;
  while (panel && panel.parentElement && panel.parentElement.tagName !== "MAIN") panel = panel.parentElement;
  const pcs = panel && getComputedStyle(panel);
  const pb = box(panel);
  put("detail.panel.width", pb ? Math.round(pb.width) : null);
  put("detail.panel.left", pb ? Math.round(pb.left) : null);
  put("detail.panel.top", pb ? Math.round(pb.top + scrollY) : null);
  put("detail.panel.background", panel ? bgOf(panel) : null);
  put("detail.panel.radius", pcs ? parseFloat(pcs.borderTopLeftRadius) : null);
  put("detail.panel.border", pcs ? border(pcs) : null);
  put("detail.panel.shadow", pcs ? shadow(pcs.boxShadow) : null);

  const back = [...document.querySelectorAll("main a")].find((a) => /back/i.test(a.textContent || ""));
  const bf = font(back);
  put("detail.back.size", bf.size); put("detail.back.weight", bf.weight); put("detail.back.color", bf.color);
  put("detail.back.text", back ? (back.textContent || "").replace(/\\s+/g, " ").trim() : null);

  const hf = font(h1);
  put("detail.title.size", hf.size); put("detail.title.weight", hf.weight); put("detail.title.color", hf.color);
  put("detail.title.text", h1 ? ownText(h1) : null);

  const price = panel && [...panel.querySelectorAll("*")].find((e) => /^\\$\\s?[\\d,.]+$/.test(ownText(e)));
  const prf = font(price);
  put("detail.price.size", prf.size); put("detail.price.weight", prf.weight); put("detail.price.color", prf.color);
  put("detail.price.text", price ? ownText(price) : null);

  const img = panel && panel.querySelector("img");
  const ib = box(img && img.parentElement);
  put("detail.image.width", ib ? Math.round(ib.width) : null);
  put("detail.image.height", ib ? Math.round(ib.height) : null);
  put("detail.image.radius", img ? parseFloat(getComputedStyle(img.parentElement).borderTopLeftRadius) : null);

  const strategy = panel && [...panel.querySelectorAll("p")].find((e) => /^active strategy/i.test((e.textContent || "").trim()));
  const note = strategy && strategy.parentElement;
  put("detail.strategy.background", note ? bgOf(note) : null);
  put("detail.strategy.border", note ? border(getComputedStyle(note)) : null);
  put("detail.strategy.size", strategy ? font(strategy).size : null);

  const add = [...document.querySelectorAll("main button")].find((b) => /^add to cart/i.test((b.textContent || "").trim()));
  const acs = add && getComputedStyle(add);
  const ab = box(add);
  put("detail.add.width", ab ? Math.round(ab.width) : null);
  put("detail.add.height", ab ? Math.round(ab.height) : null);
  put("detail.add.background", add ? bgOf(add) : null);
  put("detail.add.color", acs ? rgb(acs.color) : null);
  put("detail.add.radius", acs ? parseFloat(acs.borderTopLeftRadius) : null);
  put("detail.add.size", acs ? parseFloat(acs.fontSize) : null);
  put("detail.add.weight", acs ? Number(acs.fontWeight) : null);
  put("detail.add.shadow", acs ? shadow(acs.boxShadow) : null);
  return out;
})()`;

/** Groups for the report: which probe keys describe which part of the page. */
const GROUPS: [string, string][] = [
  ["page", "Page"],
  ["header", "Header"],
  ["logo", "Logo"],
  ["grid", "Product grid"],
  ["card", "Product card"],
  ["image", "Product image"],
  ["title", "Product title"],
  ["price", "Price"],
  ["add", "Add button"],
  ["products", "Products"],
  ["detail.panel", "Detail: panel"],
  ["detail.back", "Detail: back link"],
  ["detail.title", "Detail: title"],
  ["detail.price", "Detail: price"],
  ["detail.image", "Detail: image"],
  ["detail.strategy", "Detail: strategy note"],
  ["detail.add", "Detail: Add to Cart"],
];

/** The two pages compared: the home page, and the first product's detail page. */
const PAGES = ["home", "detail"] as const;
type PageName = (typeof PAGES)[number];

interface Capture {
  app: TargetApp;
  probe: Probe;
  png: Record<PageName, Buffer>;
}

async function ready(page: Page, button: RegExp = /^add/i) {
  await page
    .getByRole("button", { name: button })
    .first()
    .waitFor({ state: "visible", timeout: 30_000 })
    .catch(() => {});
  await page.waitForFunction(() => !window.liveSocket || window.liveSocket.isConnected(), null, { timeout: 15_000 }).catch(() => {});
  await settle(page);
  await page.waitForTimeout(500);
}

async function capture(browser: Browser, app: TargetApp, productId: string): Promise<Capture> {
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
    await page.goto(`${baseUrl(app)}/?devtools=0`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await ready(page);
    const probe = (await page.evaluate(PROBE)) as Probe;
    const shoot = () => page.screenshot({ fullPage: false, mask: (app.mask ?? []).map((s) => page.locator(s)) });
    const home = await shoot();

    await page.goto(`${baseUrl(app)}/product/${productId}?devtools=0`, { waitUntil: "domcontentloaded", timeout: 60_000 });
    await ready(page, /^add to cart/i);
    Object.assign(probe, await page.evaluate(DETAIL_PROBE));
    return { app, probe, png: { home, detail: await shoot() } };
  } finally {
    await context.close();
  }
}

// ------------------------------------------------------------ comparison

const parseRgb = (v: string) => v.match(/[\d.]+/g)?.map(Number) ?? [];

function same(a: Value, b: Value): boolean {
  if (a === null || b === null) return a === b;
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= PX_TOLERANCE;
  const sa = String(a);
  const sb = String(b);
  if (/^rgba?\(/.test(sa) && /^rgba?\(/.test(sb)) {
    const [x, y] = [parseRgb(sa), parseRgb(sb)];
    if (x.length !== y.length) return false;
    const [ax = 1, ay = 1] = [x[3], y[3]];
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) <= COLOR_TOLERANCE && Math.abs(ax - ay) < 0.05;
  }
  return sa === sb;
}

interface Verdict {
  majority: Value;
  /** True when no value is shared by more than one app: nothing to call "the" look. */
  split: boolean;
  odd: Set<string>;
}

/** The value most apps share (clustered with the tolerances above), and who differs. */
function verdict(key: string, caps: Capture[]): Verdict {
  const clusters: { value: Value; apps: string[] }[] = [];
  for (const c of caps) {
    const v = c.probe[key] ?? null;
    const hit = clusters.find((k) => same(k.value, v));
    if (hit) hit.apps.push(c.app.name);
    else clusters.push({ value: v, apps: [c.app.name] });
  }
  clusters.sort((a, b) => b.apps.length - a.apps.length);
  const top = clusters[0];
  const split = top.apps.length < 2 && caps.length > 1;
  const odd = new Set(caps.map((c) => c.app.name).filter((n) => !top.apps.includes(n)));
  return { majority: top.value, split, odd };
}

function diffPixels(a: Buffer, b: Buffer) {
  const [pa, pb] = [PNG.sync.read(a), PNG.sync.read(b)];
  const { width, height } = pa;
  const diff = new PNG({ width, height });
  const n = pixelmatch(pa.data, pb.data, diff.data, width, height, { threshold: 0.1, alpha: 0.25 });
  return { ratio: n / (width * height), png: PNG.sync.write(diff) };
}

// ---------------------------------------------------------------- report

const esc = (s: unknown) =>
  String(s ?? "–").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const swatch = (v: Value) =>
  typeof v === "string" && /^rgba?\(/.test(v) ? `<i class="sw" style="background:${v}"></i>` : "";

function renderHtml(
  caps: Capture[],
  keys: string[],
  verdicts: Map<string, Verdict>,
  ref: string,
  pixels: Record<PageName, Map<string, number>>,
) {
  const head = caps.map((c) => `<th>${esc(c.app.name)}${c.app.name === ref ? " <small>(reference)</small>" : ""}</th>`).join("");
  const body = GROUPS.map(([prefix, label]) => {
    const rows = keys.filter((k) => k.startsWith(`${prefix}.`));
    return (
      `<tr class="group"><th colspan="${caps.length + 1}">${label}</th></tr>` +
      rows
        .map((k) => {
          const v = verdicts.get(k)!;
          const cells = caps
            .map((c) => {
              const val = c.probe[k];
              const cls = v.split ? "split" : v.odd.has(c.app.name) ? "odd" : "";
              return `<td class="${cls}">${swatch(val)}${esc(val)}</td>`;
            })
            .join("");
          return `<tr><th>${esc(k.slice(prefix.length + 1))}</th>${cells}</tr>`;
        })
        .join("")
    );
  }).join("");

  const shots = PAGES.map(
    (pg) =>
      `<h2>${pg === "home" ? "Home page" : "Product detail page"}</h2>` +
      caps
        .map((c) => {
          const p = pixels[pg].get(c.app.name);
          const caption = c.app.name === ref ? "reference" : `${((p ?? 0) * 100).toFixed(1)}% of pixels differ from ${ref}`;
          return `<figure><figcaption><b>${esc(c.app.name)}</b> ${esc(caption)}</figcaption>
        <div class="pair"><img src="${shotName(c.app.name, pg)}.png" alt="${esc(c.app.name)} ${pg} page">
        ${c.app.name === ref ? "" : `<img src="${shotName(c.app.name, pg)}-diff.png" alt="pixels that differ from ${esc(ref)}">`}</div></figure>`;
        })
        .join(""),
  ).join("");

  return `<!doctype html><meta charset="utf-8"><title>Visual parity</title>
<style>
  body{font:13px/1.4 system-ui,sans-serif;margin:24px;color:#0b0b0b;background:#fbfbf9}
  h1{font-size:20px;margin:0 0 4px} h2{font-size:16px;margin:24px 0 8px} p{color:#555;margin:0 0 16px}
  table{border-collapse:collapse;background:#fff;margin-bottom:28px}
  th,td{border:1px solid #e1e0d9;padding:4px 8px;text-align:left;vertical-align:top;font-variant-numeric:tabular-nums}
  td{max-width:260px;overflow-wrap:anywhere}
  tr.group th{background:#f1f0eb;font-size:12px;text-transform:uppercase;letter-spacing:.04em}
  td.odd{background:#fde8e1;color:#7a1f00;font-weight:600}
  td.split{background:#fff7d6}
  .sw{display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:5px;border:1px solid #0002;vertical-align:-1px}
  figure{margin:0 0 24px} figcaption{margin-bottom:6px} .pair{display:flex;gap:8px}
  .pair img{width:calc(50% - 4px);border:1px solid #e1e0d9}
</style>
<h1>Visual parity</h1>
<p>Red cells differ from what most apps render; yellow rows have no majority at all. Colors are compared as rendered RGB; sizes within ${PX_TOLERANCE}px match. Pixel diffs are against <b>${esc(ref)}</b> (first screen of each page, 1280×900, product images stubbed).</p>
<table><tr><th></th>${head}</tr>${body}</table>
${shots}`;
}

const shotName = (app: string, pg: PageName) => (pg === "home" ? app : `${app}-detail`);

/** Every app reads the same catalogue, so the API's first product exists in all of them. */
async function firstProductId(): Promise<string> {
  const api = process.env.API_URL ?? "http://localhost:3001";
  try {
    const res = await fetch(`${api}/products`, { signal: AbortSignal.timeout(5000) });
    const [first] = (await res.json()) as { id: string }[];
    if (first?.id) return first.id;
  } catch {}
  console.error(`The REST API is not answering at ${api}; start it first: pnpm --filter api-rest dev`);
  process.exit(1);
}

// ------------------------------------------------------------------ main

async function main() {
  const apps = selectedApps();
  const productId = await firstProductId();
  const live: TargetApp[] = [];
  const skipped: string[] = [];
  const servers = new Map<TargetApp, ChildProcess>();

  if (PROD) {
    const busy = await busyPorts(apps);
    if (busy.length) {
      console.error(`--prod starts its own servers, but these ports are in use: ${busy.join(", ")}. Stop the dev servers first.`);
      process.exit(1);
    }
    const logDir = path.join(OUT_DIR, "logs");
    await mkdir(logDir, { recursive: true });
    for (const app of apps) {
      process.stdout.write(`  ${app.name}: building + starting...`);
      try {
        servers.set(app, await startProd(app, logDir));
        live.push(app);
        process.stdout.write(" up\n");
      } catch (err) {
        process.stdout.write(" failed\n");
        console.error((err as Error).message);
        skipped.push(app.name);
      }
    }
  } else {
    for (const app of apps) {
      if (await reachable(baseUrl(app))) live.push(app);
      else skipped.push(app.name);
    }
  }

  const caps: Capture[] = [];
  try {
    // Throw, not exit: the finally below must still stop the servers we started.
    if (live.length < 2) {
      throw new Error(`Need at least two running apps to compare (running: ${live.map((a) => a.name).join(", ") || "none"}).`);
    }
    const browser = await chromium.launch();
    try {
      for (const app of live) {
        process.stdout.write(`  capturing ${app.name}...`);
        caps.push(await capture(browser, app, productId));
        process.stdout.write(" done\n");
      }
    } finally {
      await browser.close();
    }
  } finally {
    for (const [app, server] of servers) await stopProd(app, server);
  }

  const keys = Object.keys(caps[0].probe);
  const verdicts = new Map(
    keys.map((k) => [k, INFO_ONLY.has(k) ? { majority: null, split: false, odd: new Set<string>() } : verdict(k, caps)]),
  );
  const oddCount = (name: string) => [...verdicts.values()].filter((v) => v.odd.has(name)).length;

  // Reference for the pixel diff: the app closest to the majority, unless told otherwise.
  const ref =
    process.env.PARITY_REF ?? [...caps].sort((a, b) => oddCount(a.app.name) - oddCount(b.app.name))[0].app.name;
  const refCap = caps.find((c) => c.app.name === ref);
  if (!refCap) throw new Error(`PARITY_REF=${ref} is not among the running apps`);

  await mkdir(OUT_DIR, { recursive: true });
  const pixels = { home: new Map<string, number>(), detail: new Map<string, number>() };
  for (const pg of PAGES) {
    for (const c of caps) {
      await writeFile(path.join(OUT_DIR, `${shotName(c.app.name, pg)}.png`), c.png[pg]);
      if (c === refCap) continue;
      const d = diffPixels(refCap.png[pg], c.png[pg]);
      pixels[pg].set(c.app.name, d.ratio);
      await writeFile(path.join(OUT_DIR, `${shotName(c.app.name, pg)}-diff.png`), d.png);
    }
  }
  const worstPixels = (name: string) => Math.max(...PAGES.map((pg) => pixels[pg].get(name) ?? 0));
  await writeFile(path.join(OUT_DIR, "index.html"), renderHtml(caps, keys, verdicts, ref, pixels));
  await writeFile(
    path.join(OUT_DIR, "parity.json"),
    JSON.stringify(
      {
        reference: ref,
        productId,
        apps: caps.map((c) => ({
          name: c.app.name,
          probe: c.probe,
          pixelRatio: Object.fromEntries(PAGES.map((pg) => [pg, pixels[pg].get(c.app.name) ?? 0])),
        })),
      },
      null,
      2,
    ),
  );

  // Console summary: one line per app, then what makes each one the odd one out.
  console.log(`\nPixel reference: ${ref}${process.env.PARITY_REF ? "" : " (closest to the majority)"}\n`);
  console.log("| app | styles that differ from the majority | pixels differing (home) | pixels differing (detail) | products |");
  console.log("| --- | ---: | ---: | ---: | --- |");
  const pct = (name: string, pg: PageName) => {
    const p = pixels[pg].get(name);
    return p === undefined ? "reference" : `${(p * 100).toFixed(1)}%`;
  };
  for (const c of caps) {
    console.log(
      `| ${c.app.name} | ${oddCount(c.app.name)} | ${pct(c.app.name, "home")} | ${pct(c.app.name, "detail")} | ${c.probe["products.count"]}: ${String(c.probe["products.names"]).split(" | ").slice(0, 3).join(", ")}… |`,
    );
  }
  console.log("");
  for (const c of caps) {
    const diffs = keys.filter((k) => verdicts.get(k)!.odd.has(c.app.name));
    if (!diffs.length) continue;
    console.log(`${c.app.name}:`);
    for (const k of diffs) console.log(`  ${k}: ${c.probe[k]}  (most apps: ${verdicts.get(k)!.majority})`);
  }
  // Every app names itself in the logo, so two identical logos mean two ports
  // serve the same app (a stale dev server holding another app's port, e.g. a
  // second Vite on [::1] shadowing Next on 0.0.0.0). Comparing them proves nothing.
  const byLogo = new Map<string, string[]>();
  for (const c of caps) {
    const logo = String(c.probe["logo.text"]);
    byLogo.set(logo, [...(byLogo.get(logo) ?? []), c.app.name]);
  }
  const impostors = [...byLogo].filter(([, names]) => names.length > 1);
  for (const [logo, names] of impostors) {
    console.log(`\nSame app on several ports: ${names.join(", ")} all show "${logo}". Check what is listening on each port.`);
  }
  const split = keys.filter((k) => verdicts.get(k)!.split);
  if (split.length) console.log(`\nNo majority at all: ${split.join(", ")}`);
  if (skipped.length) console.log(`\nSkipped (${PROD ? "failed to build or start" : "not running"}): ${skipped.join(", ")}`);
  console.log(`\nReport: ${path.relative(process.cwd(), path.join(OUT_DIR, "index.html"))}`);

  if (CHECK) {
    const failing = caps.filter((c) => oddCount(c.app.name) > 0 || worstPixels(c.app.name) > MAX_PIXEL_RATIO);
    // Built by us, so an app that did not come up is a failure, not a skip.
    if (PROD && skipped.length) {
      console.error(`\nParity check failed: ${skipped.join(", ")} did not build or start.`);
      process.exit(1);
    }
    if (impostors.length) {
      console.error("\nParity check failed: some ports serve the same app.");
      process.exit(1);
    }
    if (failing.length || split.length) {
      console.error(`\nParity check failed: ${failing.map((c) => c.app.name).join(", ") || "no majority on some styles"}`);
      process.exit(1);
    }
    console.log("\nParity check passed.");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
