/**
 * Accessibility of every DOM storefront: axe-core on each page state, and a keyboard walk of
 * the cart.
 *
 *   pnpm a11y                          # the apps that are running
 *   pnpm a11y --prod                   # build + serve each first (what CI runs)
 *   APPS=web-react,web-solid pnpm a11y
 *
 * Exits 1 on any violation. Writes a11y-report/<apps>.json.
 *
 * Needs api-rest on :3001, or wherever API_URL says: the storefronts' calls are sent there.
 * Telemetry is stubbed, so a run writes nothing to the database.
 */
import { chromium, expect, type Browser, type Page } from "@playwright/test";
import type { ChildProcess } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { keyboardWalk, scan, type Finding } from "../a11y";
import { baseUrl, selectedApps, type TargetApp } from "../apps";
import { stubGateway } from "../gateway-fixture";
import { busyPorts, reachable, startProd, stopProd } from "../prod-servers";
import { settle, stabilize } from "../stabilize";

declare global {
  interface Window {
    liveSocket?: { isConnected(): boolean };
  }
}

const PROD = process.argv.includes("--prod");
const OUT_DIR = path.join(import.meta.dirname, "..", "a11y-report");
/** What the storefronts are written to call. */
const APP_API = "http://localhost:3001";
const API_URL = process.env.API_URL ?? APP_API;

/** So the performance dashboard has a table and a chart to scan. */
const TELEMETRY = ["react", "solid"].map((framework, i) => ({
  id: String(i),
  createdAt: "2026-01-01T00:00:00.000Z",
  framework,
  metricName: "LCP",
  value: 100 + i * 20,
  path: "/",
  testSession: `00000000-0000-4000-8000-00000000000${i}`,
}));

interface State {
  name: string;
  run: (page: Page, app: TargetApp) => Promise<void>;
}

async function ready(page: Page) {
  await page.waitForFunction(() => !window.liveSocket || window.liveSocket.isConnected());
  await settle(page);
}

async function visit(page: Page, app: TargetApp, route: string) {
  await page.goto(`${baseUrl(app)}${route}`);
  await ready(page);
}

async function home(page: Page, app: TargetApp) {
  await visit(page, app, "/");
  await page.getByRole("button", { name: /^add/i }).first().waitFor();
}

async function openCart(page: Page) {
  await page.getByRole("button", { name: "Open cart" }).click();
  // In the viewport, not only "visible", which a closed drawer off screen already is. web-phoenix
  // opens it with a server round trip, and until then it is inert and loses what is typed into it.
  await expect(page.getByRole("button", { name: "Close", exact: true })).toBeInViewport();
}

async function cartWithItem(page: Page, app: TargetApp) {
  await home(page, app);
  await page.getByRole("button", { name: "Add", exact: true }).first().click();
  await page.locator('button[aria-label="Open cart"] span').getByText("1").waitFor();
  await openCart(page);
}

async function applyCode(page: Page, code: string, result: string) {
  await page.getByPlaceholder("Promo Code").fill(code);
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await page.getByText(result).waitFor();
}

function states(app: TargetApp, productId: string): State[] {
  const route = (name: string, at: string): State => ({ name, run: (page) => visit(page, app, at) });
  const all: State[] = [
    { name: "home", run: (page) => home(page, app) },
    {
      name: "product",
      run: async (page) => {
        await visit(page, app, `/product/${productId}`);
        await page.getByRole("button", { name: "Add to Cart" }).waitFor();
      },
    },
    route("product-not-found", "/product/nope"),
    {
      name: "cart-empty",
      run: async (page) => {
        await home(page, app);
        await openCart(page);
      },
    },
    { name: "cart-item", run: (page) => cartWithItem(page, app) },
    {
      name: "promo-invalid",
      run: async (page) => {
        await cartWithItem(page, app);
        await applyCode(page, "nope", "Invalid code");
      },
    },
    {
      name: "promo-applied",
      run: async (page) => {
        await cartWithItem(page, app);
        await applyCode(page, "SAVE10", "Code SAVE10 applied!");
      },
    },
    {
      name: "devtools-overlay",
      run: async (page) => {
        await visit(page, app, "/?devtools=1");
        await page.getByRole("button", { name: /devtools/ }).click();
      },
    },
  ];
  // web-next and web-phoenix fetch on their server, out of the browser's reach.
  if (app.name !== "web-next" && app.name !== "web-phoenix") {
    all.push({
      name: "api-down",
      run: async (page) => {
        await page.route(`${APP_API}/products`, (r) => r.abort());
        await visit(page, app, "/");
        await page.getByText(/error loading products/i).waitFor({ timeout: 30_000 });
      },
    });
  }
  if (app.name === "web-react") {
    all.push(
      {
        name: "under-the-hood",
        run: async (page) => {
          await home(page, app);
          await page.getByRole("button", { name: "Add", exact: true }).first().click();
          await page.getByRole("button", { name: "Under the hood" }).click();
        },
      },
      ...["concurrent", "external-store", "paint", "streaming", "loading"].map((lab) => route(`lab-${lab}`, `/lab/${lab}`)),
      route("dashboard", "/performance-dashboard"),
      {
        name: "gateway",
        run: async (page) => {
          await stubGateway(page);
          await visit(page, app, "/performance-dashboard/gateway");
          await page.getByRole("heading", { name: "Recent hops" }).waitFor();
        },
      },
      {
        name: "gateway-down",
        run: async (page) => {
          await stubGateway(page, () => false);
          await visit(page, app, "/performance-dashboard/gateway");
          await page.getByRole("heading", { name: "The MCP gateway is not running" }).waitFor();
        },
      },
    );
  }
  if (app.name === "web-svelte") all.push(route("products", "/products"));
  if (app.name === "web-phoenix") all.push(route("lab", "/lab"));
  return all;
}

/** A clean page: empty cart, stubbed images and telemetry. */
async function withPage<T>(browser: Browser, run: (page: Page) => Promise<T>): Promise<T> {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 }, reducedMotion: "reduce" });
  context.setDefaultTimeout(10_000);
  try {
    const page = await context.newPage();
    if (API_URL !== APP_API) {
      await page.route(`${APP_API}/**`, (r) => r.continue({ url: r.request().url().replace(APP_API, API_URL) }));
    }
    // Registered last, so it wins over the redirect above.
    await page.route("**/telemetry", (r) =>
      r.request().method() === "GET" ? r.fulfill({ json: TELEMETRY }) : r.abort(),
    );
    await stabilize(page);
    // stabilize() styles the current document only; scans need transitions off in every one.
    await page.addInitScript(() => {
      document.addEventListener("DOMContentLoaded", () => {
        const style = document.createElement("style");
        style.textContent = "*, *::before, *::after { animation: none !important; transition: none !important; }";
        document.head.append(style);
      });
    });
    return await run(page);
  } finally {
    await context.close();
  }
}

interface Result {
  app: string;
  state: string;
  violations: Finding[];
  incomplete: string[];
}

async function main() {
  const apps = selectedApps();
  const api = await fetch(`${API_URL}/products`).catch(() => undefined);
  if (!api?.ok) throw new Error(`The REST API is not answering at ${API_URL}; start it: pnpm --filter api-rest dev`);
  const [first] = (await api.json()) as { id: string }[];
  if (!first) throw new Error("The catalogue is empty; seed it: pnpm --filter @techstore/db seed");

  await mkdir(path.join(OUT_DIR, "logs"), { recursive: true });
  // Named for its apps: CI runs this twice, and the second run must not replace the first.
  const report = path.join(OUT_DIR, `${apps.map((a) => a.name.replace(/^web-/, "")).join("-")}.json`);
  const results: Result[] = [];
  const failed: string[] = [];
  const browser = await chromium.launch();
  try {
    if (PROD) {
      const busy = await busyPorts(apps);
      if (busy.length) throw new Error(`--prod needs these ports free: ${busy.join(", ")}`);
    }
    for (const target of apps) {
      // web-next's server fetches for itself, so it needs telling where the API is.
      const app = { ...target, prod: { ...target.prod, env: { API_URL, ...target.prod.env } } };
      let server: ChildProcess | undefined;
      console.log(app.name);
      try {
        if (PROD) server = await startProd(app, path.join(OUT_DIR, "logs"));
        else if (!(await reachable(baseUrl(app)))) throw new Error(`not answering on :${app.port}; start it or pass --prod`);

        for (const state of states(app, first.id)) {
          try {
            const found = await withPage(browser, async (page) => {
              await state.run(page, app);
              return scan(page);
            });
            results.push({ app: app.name, state: state.name, ...found });
            if (!found.violations.length) console.log(`  ok    ${state.name}`);
            else {
              failed.push(`${app.name}:${state.name}`);
              console.log(`  FAIL  ${state.name}`);
              for (const v of found.violations) {
                console.log(`        ${v.rule} (${v.impact}) x${v.nodes.length}: ${v.help}`);
                for (const node of v.nodes.slice(0, 3)) console.log(`          ${node.target}\n            ${node.why}`);
              }
            }
          } catch (err) {
            failed.push(`${app.name}:${state.name}`);
            console.log(`  FAIL  ${state.name} (never got there): ${(err as Error).message.split("\n")[0]}`);
          }
        }

        const problems = await withPage(browser, (page) => keyboardWalk(page, { home: () => home(page, app) }));
        if (!problems.length) console.log("  ok    keyboard-cart");
        else {
          failed.push(`${app.name}:keyboard-cart`);
          console.log(`  FAIL  keyboard-cart\n        ${problems.join("\n        ")}`);
        }
      } catch (err) {
        failed.push(app.name);
        console.log(`  FAIL  ${(err as Error).message}`);
      } finally {
        if (server) await stopProd(app, server);
      }
    }
  } finally {
    await browser.close();
    await writeFile(report, JSON.stringify(results, null, 2));
  }

  const undecided = [...new Set(results.flatMap((r) => r.incomplete))];
  if (undecided.length) console.log(`\nFor a person to check (axe could not decide): ${undecided.join(", ")}`);
  console.log(`Report: ${path.relative(process.cwd(), report)}`);
  if (failed.length) throw new Error(`\n${failed.length} failing: ${failed.join(", ")}`);
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exitCode = 1;
});
