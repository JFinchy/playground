/**
 * The same shopping behaviour, checked in every storefront.
 *
 *   pnpm behaviour          # against apps already running
 *   pnpm behaviour --prod   # build and serve them first (what CI runs)
 *   APPS=web-solid,web-leptos SCENARIOS=reload,expiry pnpm behaviour --prod
 *
 * Parity compares how the apps look; this compares what they do: cart, promo
 * codes, the 5-minute reservation across a reload, and failures of the API.
 * Client-side timers run on Playwright's fake clock. web-phoenix keeps its cart
 * on the server, so it skips the scenarios that need that clock or a reload
 * (losing the cart on reload is documented). Needs api-rest up.
 */
import { chromium, expect, type Browser, type BrowserContext, type Page } from "@playwright/test";
import { once } from "node:events";
import { mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import path from "node:path";
import { APPS, baseUrl, type TargetApp } from "../apps";
import { stubGateway } from "../gateway-fixture";
import { busyPorts, reachable, startProd, stopProd } from "../prod-servers";
import { stubRemoteImages } from "../stabilize";

const PROD = process.argv.includes("--prod");
/** What the storefronts are written to call; their calls are sent on to API_URL. */
const APP_API = "http://localhost:3001";
const API_URL = process.env.API_URL ?? APP_API;
const STOREFRONTS = ["web-react", "web-solid", "web-svelte", "web-next", "web-leptos", "web-phoenix", "web-vanilla"];

/** Not a storefront with a cart timer, but it must still say when the API is down. */
const STYLE_LAB: TargetApp = {
  name: "style-lab",
  port: 4010,
  cwd: "apps/style-lab",
  command: "",
  routes: ["/"],
  prod: {
    build: "pnpm exec vite build",
    serve: "pnpm exec vite preview --outDir dist/tailwind --port 4010 --strictPort",
    env: { ENGINE: "tailwind" },
  },
};

type Product = { id: string; name: string; price: number };

/**
 * web-next fetches on its server, out of the browser's reach, so it is given
 * this in place of the API: one that a scenario can take away.
 */
let apiDown = false;
const proxy = createServer((req, res) => {
  if (apiDown) return void res.writeHead(503).end();
  fetch(`${API_URL}${req.url}`)
    .then(async (r) => res.writeHead(r.status, { "content-type": "application/json" }).end(Buffer.from(await r.arrayBuffer())))
    .catch(() => res.writeHead(502).end());
});

/** One page of one app, with the handful of things a shopper does. */
function shop(app: TargetApp, context: BrowserContext, page: Page, products: Product[]) {
  const serverSide = app.name === "web-phoenix";
  const drawer = page.locator("div.fixed.right-0");
  const button = (name: string) => drawer.getByRole("button", { name, exact: true });
  const self = {
    app,
    context,
    page,
    products,
    drawer,
    button,
    badge: page.locator('button[aria-label="Open cart"] span'),
    // Unanchored: some apps indent this text, and some hide the node instead of removing it.
    timer: page.getByText(/Time Remaining:/),
    promo: drawer.getByPlaceholder("Promo Code"),
    async goto(route = "/") {
      await page.goto(`${baseUrl(app)}${route}`);
      await self.ready();
    },
    async ready() {
      await page.getByRole("button", { name: /^add/i }).first().waitFor();
      await page.waitForLoadState("networkidle");
      await page.waitForFunction(() => !window.liveSocket || window.liveSocket.isConnected());
    },
    /** Lets `ms` pass: on the fake clock, or for real where the server keeps time. */
    run: (ms: number) => (serverSide ? page.waitForTimeout(ms) : page.clock.runFor(ms)),
    async add(n: number) {
      await page.getByRole("button", { name: "Add", exact: true }).nth(n).click();
      await self.run(300);
    },
    async open() {
      await page.getByRole("button", { name: "Open cart" }).click();
      // web-phoenix opens with a server round trip; until then the drawer loses what is typed.
      await expect(button("Close")).toBeInViewport();
    },
    close: () => button("Close").click(),
    async apply(code: string) {
      await self.promo.fill(code);
      await button("Apply").click();
    },
  };
  return self;
}
type Shop = ReturnType<typeof shop>;

interface Scenario {
  name: string;
  apps: (app: string) => boolean;
  run: (s: Shop) => Promise<void>;
}

const storefront = (app: string) => STOREFRONTS.includes(app);
/** Timers and storage live in the browser. */
const clientCart = (app: string) => storefront(app) && app !== "web-phoenix";
const only = (...names: string[]) => (app: string) => names.includes(app);

const SCENARIOS: Scenario[] = [
  {
    name: "cart",
    apps: storefront,
    async run(s) {
      await s.goto();
      await s.add(0);
      await expect(s.badge).toHaveText("1");
      await s.add(1);
      await s.add(0);
      await expect(s.badge).toHaveText("3");
      await s.open();
      await expect(s.drawer.getByText(`$${s.products[0].price} x 2`)).toBeVisible();
      await expect(s.drawer.getByText(`$${s.products[1].price} x 1`)).toBeVisible();
      await expect(s.timer).toHaveText(/0?(5:00|4:5\d)\s*$/);
    },
  },
  {
    name: "promo",
    apps: storefront,
    async run(s) {
      await s.goto();
      await s.add(0);
      await s.open();
      await s.apply("nope");
      await s.run(1100);
      await expect(s.drawer.getByText("Invalid code")).toBeVisible();
      // Filled, not typed: the same as pasting with the mouse or autofill.
      await s.apply(" save10 ");
      await s.run(1100);
      await expect(s.drawer.getByText("Code SAVE10 applied!")).toBeVisible();
      await s.button("Remove").click();
      await s.apply("minus20");
      await s.run(1100);
      await expect(s.drawer.getByText("Code MINUS20 applied!")).toBeVisible();
      // web-react's drawer cannot remove a line, so its total cannot drop below the discount.
      if (s.app.name === "web-react") return;
      await s.drawer.getByRole("button", { name: /^(×|Remove .+)$/ }).click();
      await expect(s.drawer.getByText("Your cart is empty.")).toBeVisible();
      await expect(s.drawer, "a negative total").not.toContainText("$-");
    },
  },
  {
    name: "reload",
    apps: clientCart,
    async run(s) {
      await s.goto();
      await s.add(0);
      await s.run(60_000);
      await expect(s.timer).toHaveText(/0?(4:00|3:5\d)\s*$/);
      await s.page.reload();
      await s.ready();
      await expect(s.badge).toHaveText("1");
      await s.run(60_000);
      await expect(s.timer).toHaveText(/0?(3:00|2:5\d)\s*$/);
    },
  },
  {
    name: "reload-during-promo-check",
    apps: clientCart,
    async run(s) {
      await s.goto();
      await s.add(0);
      await s.open();
      await s.apply("SAVE10");
      await s.page.reload();
      await s.ready();
      await expect(s.badge).toHaveText("1");
      await s.open();
      await expect(s.button("Apply")).toBeEnabled();
    },
  },
  {
    name: "expiry",
    apps: clientCart,
    async run(s) {
      await s.goto();
      await s.add(0);
      await s.run(302_000);
      await expect(s.timer).toBeHidden();
      await expect(s.badge).toBeHidden();
      await s.add(0);
      await s.run(10_000);
      await expect(s.timer).toHaveText(/0?4:(4[6-9]|50)\s*$/);
    },
  },
  {
    name: "promo-check-outlives-cart",
    apps: clientCart,
    async run(s) {
      await s.goto();
      await s.add(0);
      await s.open();
      await s.run(299_000);
      for (let i = 0; i < 30 && !/0?0:00$/.test(await s.timer.innerText()); i++) await s.run(100);
      await expect(s.timer).toHaveText(/0?0:00\s*$/);
      await s.apply("SAVE10");
      await s.run(3000);
      await s.close();
      await s.add(0);
      await s.open();
      await expect(s.promo).toBeVisible();
      await expect(s.drawer.getByText("Code SAVE10 applied!")).toBeHidden();
    },
  },
  {
    name: "api-down",
    apps: only("web-react", "web-solid", "web-leptos", "web-vanilla", "style-lab"),
    async run(s) {
      const errors: string[] = [];
      s.page.on("pageerror", (e) => errors.push(e.message));
      await s.page.route(`${APP_API}/products`, (route) => route.abort());
      await s.page.goto(`${baseUrl(s.app)}/`);
      await s.page.clock.runFor(30_000);
      await expect(s.page.getByText(/error loading products/i)).toBeVisible({ timeout: 15_000 });
      expect(errors).toEqual([]);
    },
  },
  {
    name: "api-down-then-retry",
    // Needs the server we start ourselves, pointed at the proxy.
    apps: (app) => PROD && app === "web-next",
    async run(s) {
      apiDown = true;
      try {
        await s.page.goto(`${baseUrl(s.app)}/`);
        await expect(s.page.getByText(/error loading products/i)).toBeVisible();
      } finally {
        apiDown = false;
      }
      await s.page.getByRole("button", { name: "Try again" }).click();
      await expect(s.page.getByRole("button", { name: "Add", exact: true }).first()).toBeVisible();
    },
  },
  {
    name: "nav-links",
    apps: storefront,
    async run(s) {
      await s.goto();
      const links = s.page.locator("header nav a");
      const hrefs = await links.evaluateAll((all) => all.map((a) => a.getAttribute("href")!));
      for (const href of hrefs) {
        await s.goto();
        await s.page.locator(`header nav a[href="${href}"]`).click();
        await expect(s.page.locator("h1").filter({ hasText: "TechStore" }), `link ${href}`).toBeVisible();
      }
    },
  },
  {
    name: "promo-box-with-every-store",
    apps: only("web-solid"),
    async run(s) {
      await s.goto();
      const select = s.page.locator("header select").filter({ has: s.page.locator('option[value="query"]') });
      for (const store of await select.locator("option").evaluateAll((all) => all.map((o) => o.getAttribute("value")!))) {
        await select.selectOption(store);
        await s.add(0);
        await s.open();
        await expect(s.promo, `with the ${store} store`).toBeVisible();
        await s.close();
      }
    },
  },
  {
    name: "images-blocked",
    apps: only("web-svelte"),
    async run(s) {
      let requests = 0;
      await s.page.unrouteAll();
      await s.page.route(/^https?:\/\/(?!localhost)/, (route) => {
        requests++;
        return route.abort();
      });
      await s.page.goto(`${baseUrl(s.app)}/`);
      await s.page.waitForTimeout(3000);
      const images = await s.page.locator("img").count();
      expect(requests, `${images} images`).toBeLessThanOrEqual(images * 2 + 5);
    },
  },
  {
    name: "api-recovers",
    apps: only("web-vanilla"),
    async run(s) {
      await s.page.route(`${APP_API}/products`, (route) => route.abort(), { times: 1 });
      await s.page.goto(`${baseUrl(s.app)}/`);
      await expect(s.page.getByText(/error loading products/i)).toBeVisible();
      // Somewhere else and back to Shop, without reloading the page.
      await s.page.evaluate(() => {
        history.pushState(null, "", "/product/unknown");
        dispatchEvent(new PopStateEvent("popstate"));
      });
      await s.page.locator("header nav a[href='/']").click();
      await expect(s.page.getByRole("button", { name: "Add", exact: true }).first()).toBeVisible();
    },
  },
  {
    name: "late-response",
    apps: only("web-vanilla"),
    async run(s) {
      await s.page.route(`${APP_API}/products/*`, async (route) => {
        await new Promise((r) => setTimeout(r, 1000));
        await route.fallback();
      });
      await s.goto();
      await s.page.locator('a[href^="/product/"]').first().click();
      await s.page.goBack();
      await s.page.waitForTimeout(2000);
      await expect(s.page.getByRole("button", { name: "Add to Cart" })).toHaveCount(0);
      await expect(s.page.getByRole("button", { name: "Add", exact: true }).first()).toBeVisible();
    },
  },
  {
    name: "lab-filter",
    apps: only("web-phoenix"),
    async run(s) {
      await s.page.goto(`${baseUrl(s.app)}/lab`);
      await s.page.waitForFunction(() => window.liveSocket?.isConnected());
      const rows = s.page.locator("#product-stream > div");
      await expect(rows).toHaveCount(s.products.length);
      await s.page.getByPlaceholder("Filter products by name...").pressSequentially(s.products[0].name);
      const matches = s.products.filter((p) => p.name.toLowerCase().includes(s.products[0].name.toLowerCase())).length;
      await expect(rows).toHaveCount(matches);
    },
  },
  {
    name: "gateway-down",
    apps: only("web-react"),
    async run(s) {
      const errors: string[] = [];
      s.page.on("pageerror", (e) => errors.push(e.message));
      await stubGateway(s.page, () => false);
      await s.page.goto(`${baseUrl(s.app)}/performance-dashboard/gateway`);
      await expect(s.page.getByText("The MCP gateway is not running")).toBeVisible();
      // The shop behind it is untouched, without a reload.
      await s.page.locator("header nav a[href='/']").click();
      await s.add(0);
      await expect(s.badge).toHaveText("1");
      expect(errors).toEqual([]);
    },
  },
  {
    name: "gateway-stops",
    apps: only("web-react"),
    async run(s) {
      let up = true;
      let requests = 0;
      await stubGateway(s.page, () => (requests++, up));
      await s.page.goto(`${baseUrl(s.app)}/performance-dashboard/gateway`);
      await expect(s.page.getByRole("heading", { name: "Recent hops" })).toBeVisible();
      await expect(s.page.getByRole("region", { name: "Failed hops" })).toContainText("tools/call fail");
      up = false;
      await s.run(6000);
      await expect(s.page.getByText("The MCP gateway is not running")).toBeVisible();
      // Not asked over and over once it has stopped answering.
      const asked = requests;
      await s.run(30_000);
      expect(requests).toBe(asked);
      up = true;
      await s.page.getByRole("button", { name: "Try again" }).click();
      await expect(s.page.getByRole("heading", { name: "Recent hops" })).toBeVisible();
    },
  },
  {
    name: "lab-stream-fails",
    apps: only("web-react"),
    async run(s) {
      await s.page.route(`${APP_API}/stream-demo**`, (route) => route.abort());
      await s.page.goto(`${baseUrl(s.app)}/lab/streaming`);
      const run = s.page.getByRole("button", { name: /^Run/ });
      await run.click();
      await expect(run).toBeEnabled();
      await expect(run).toHaveText("Run");
    },
  },
];

async function check(browser: Browser, app: TargetApp, scenario: Scenario, products: Product[]) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  context.setDefaultTimeout(5000);
  try {
    const page = await context.newPage();
    await stubRemoteImages(page);
    if (API_URL !== APP_API) {
      await page.route(`${APP_API}/**`, (r) => r.continue({ url: r.request().url().replace(APP_API, API_URL) }));
    }
    // Registered after the redirect, so this and a scenario's own routes win over it.
    await page.route("**/telemetry", (route) => route.abort());
    if (app.name !== "web-phoenix") await page.clock.install();
    await scenario.run(shop(app, context, page, products));
  } finally {
    await context.close();
  }
}

async function main() {
  if (!(await reachable(`${API_URL}/products`))) {
    throw new Error(`The REST API is not answering at ${API_URL}; start it: pnpm --filter api-rest dev`);
  }
  const products = (await (await fetch(`${API_URL}/products`)).json()) as Product[];

  const pick = (value?: string) => value?.split(",").map((s) => s.trim()).filter(Boolean);
  const wantApps = pick(process.env.APPS);
  const wantScenarios = pick(process.env.SCENARIOS);
  const all = [...APPS.filter((a) => storefront(a.name)), STYLE_LAB];
  const apps = wantApps ? all.filter((a) => wantApps.includes(a.name)) : all;
  const scenarios = wantScenarios ? SCENARIOS.filter((s) => wantScenarios.includes(s.name)) : SCENARIOS;
  if (!apps.length || !scenarios.length) throw new Error("APPS or SCENARIOS matched nothing.");

  const logs = path.join(import.meta.dirname, "..", "bench-results", "logs");
  const servers = new Map<TargetApp, Awaited<ReturnType<typeof startProd>>>();
  const failed: string[] = [];
  const browser = await chromium.launch();
  try {
    if (PROD) {
      const busy = await busyPorts(apps);
      if (busy.length) throw new Error(`--prod needs these ports free: ${busy.join(", ")}`);
      await mkdir(logs, { recursive: true });
      proxy.listen(0);
      await once(proxy, "listening");
      const api = `http://localhost:${(proxy.address() as { port: number }).port}`;
      const next = apps.find((a) => a.name === "web-next");
      if (next) apps[apps.indexOf(next)] = { ...next, prod: { ...next.prod, env: { ...next.prod.env, API_URL: api } } };
    }
    for (const app of apps) {
      if (PROD) servers.set(app, await startProd(app, logs));
      else if (!(await reachable(baseUrl(app)))) throw new Error(`${app.name} is not answering on :${app.port}; start it or pass --prod`);
      console.log(app.name);
      for (const scenario of scenarios.filter((s) => s.apps(app.name))) {
        try {
          await check(browser, app, scenario, products);
          console.log(`  ok    ${scenario.name}`);
        } catch (err) {
          failed.push(`${app.name}:${scenario.name}`);
          const why = (err as Error).message.replace(/\u001b\[[0-9;]*m/g, "").split("\n").filter(Boolean).slice(0, 6);
          console.log(`  FAIL  ${scenario.name}\n        ${why.join("\n        ")}`);
        }
      }
    }
  } finally {
    await browser.close();
    for (const [app, server] of servers) await stopProd(app, server);
    proxy.close();
  }
  if (failed.length) throw new Error(`\n${failed.length} failing: ${failed.join(", ")}`);
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exitCode = 1;
});
