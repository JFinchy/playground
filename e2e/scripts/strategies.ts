/**
 * The same cart behaviour, checked against every React cart store.
 *
 *   pnpm strategies            # against web-react already listening on :4000
 *   pnpm strategies --prod     # build and serve web-react first (what CI runs)
 *   STRATEGIES=xstate,mobx pnpm strategies
 *
 * The bench compares the stores, so they must do the same thing: add, count,
 * total, reserve for 5 minutes, check promo codes, survive a reload, expire.
 * Timers are driven by Playwright's fake clock. Needs api-rest up.
 */
import { chromium, expect, type Browser } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { APPS, baseUrl } from "../apps";
import { busyPorts, reachable, startProd, stopProd } from "../prod-servers";
import { stubRemoteImages } from "../stabilize";
import { selectedStrategies, type Strategy } from "../strategies";
import { apiArgs } from "../app-api";

const app = APPS.find((a) => a.name === "web-react")!;
const PROD = process.argv.includes("--prod");
const API_URL = process.env.API_URL ?? "http://localhost:3001";

const money = (n: number) => `$${n.toFixed(2)}`;

async function check(browser: Browser, strategy: Strategy, products: { price: number }[]) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const errors: string[] = [];
  const scripts: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  page.on("request", (r) => r.resourceType() === "script" && scripts.push(r.url()));
  await stubRemoteImages(page);
  await page.route("**/telemetry", (route) => route.abort());
  await page.clock.install();

  const run = (ms: number) => page.clock.runFor(ms);
  const badge = page.locator('button[aria-label="Open cart"] span');
  const timer = page.getByText(/^Time Remaining:/);
  const add = (n: number) => page.getByRole("button", { name: "Add", exact: true }).nth(n).click();
  const drawer = page.locator("div.fixed.right-0");
  const openCart = () => page.getByRole("button", { name: "Open cart" }).click();
  const closeCart = () => drawer.getByRole("button", { name: "Close" }).click();
  const applyPromo = async (code: string) => {
    await drawer.getByPlaceholder("Promo Code").fill(code);
    await drawer.getByRole("button", { name: "Apply" }).click();
    await run(1100);
  };
  const [first, second] = products.map((p) => p.price);

  await page.goto(`${baseUrl(app)}/?strategy=${strategy}`);
  await page.getByRole("button", { name: "Add", exact: true }).first().waitFor();
  await expect(badge).toHaveCount(0);
  await expect(timer).toHaveCount(0);

  // The first add starts the reservation; the same product stacks.
  await add(0);
  await run(300);
  await expect(badge).toHaveText("1");
  await expect(timer).toHaveText(/(5:00|4:59)$/);
  await add(1);
  await add(0);
  await run(300);
  await expect(badge).toHaveText("3");

  await openCart();
  const subtotal = first * 2 + second;
  await expect(drawer.getByText(`$${first} x 2`)).toBeVisible();
  await expect(drawer.getByText(`$${second} x 1`)).toBeVisible();
  await expect(drawer.getByText(money(subtotal)).first()).toBeVisible();

  await applyPromo("nope");
  await expect(drawer.getByText("Invalid code")).toBeVisible();
  await applyPromo(" save10 ");
  await expect(drawer.getByText("Code SAVE10 applied!")).toBeVisible();
  await expect(drawer.getByText(`-${money(subtotal * 0.1)}`)).toBeVisible();
  await drawer.getByRole("button", { name: "Remove" }).click();
  await applyPromo("MINUS20");
  await expect(drawer.getByText(`-${money(Math.min(20, subtotal))}`)).toBeVisible();

  // The countdown runs, and a reload carries on with the same cart and store.
  await run(60_000);
  await expect(timer).toHaveText(/3:5\d$/);
  await page.reload();
  await expect(badge).toHaveText("3");
  await expect(timer).toHaveText(/3:\d\d$/);
  await openCart();
  await expect(drawer.getByText("Code MINUS20 applied!")).toBeVisible();

  // A second tab on the same cart must not make the reservation run any faster.
  const other = await context.newPage();
  await stubRemoteImages(other);
  await other.route("**/telemetry", (route) => route.abort());
  await other.goto(`${baseUrl(app)}/?strategy=${strategy}`);
  await other.getByRole("button", { name: "Add", exact: true }).first().waitFor();
  const seconds = async () => {
    const [m, s] = (await timer.innerText()).split(" ").pop()!.split(":").map(Number);
    return m * 60 + s;
  };
  const left = await seconds();
  await run(30_000);
  expect(left - (await seconds()), "seconds counted in 30, with two tabs open").toBeLessThanOrEqual(32);
  await other.close();

  // Expiry empties everything, and the next add starts a fresh five minutes.
  await run(301_000);
  await expect(timer).toHaveCount(0);
  await expect(badge).toHaveCount(0);
  await expect(drawer.getByText("Your cart is empty.")).toBeVisible();
  await closeCart();
  await add(0);
  await run(300);
  await expect(timer).toHaveText(/(5:00|4:59)$/);
  await run(5_000);
  await expect(timer).toHaveText(/4:5\d$/);

  // The product page adds to the same cart, and keeps the store across a reload.
  await page.locator('a[href^="/product/"]').nth(2).click();
  await page.getByRole("button", { name: "Add to Cart" }).click();
  await run(300);
  await expect(badge).toHaveText("2");
  await page.reload();
  await expect(badge).toHaveText("2");

  // A promo check still running when the reservation expires must not land on the empty cart.
  await page.goto(`${baseUrl(app)}/?strategy=${strategy}`);
  await page.getByRole("button", { name: "Add", exact: true }).first().waitFor();
  await run(((await seconds()) - 3) * 1000);
  await openCart();
  for (let i = 0; i < 100 && !/ 0:00$/.test(await timer.innerText()); i++) await run(100);
  await drawer.getByPlaceholder("Promo Code").fill("SAVE10");
  await drawer.getByRole("button", { name: "Apply" }).click();
  await run(3_000);
  await expect(timer).toHaveCount(0);
  await closeCart();
  await add(0);
  await run(300);
  await openCart();
  await expect(drawer.getByPlaceholder("Promo Code")).toBeVisible();
  await expect(drawer.getByText("Code SAVE10 applied!")).toHaveCount(0);

  // Only the selected store was downloaded.
  if (PROD) {
    const chunk = (name: string) => scripts.some((url) => new RegExp(`/assets/${name}-[^/]+\\.js$`).test(url));
    expect(chunk(strategy), `${strategy} chunk requested`).toBe(true);
    const others = selectedStrategies("all").filter((s) => s !== strategy && chunk(s));
    expect(others, "other store chunks requested").toEqual([]);
  }
  expect(errors).toEqual([]);
  await context.close();
}

async function main() {
  if (!(await reachable(`${API_URL}/products`))) {
    throw new Error(`The REST API is not answering at ${API_URL}; start it: pnpm --filter api-rest dev`);
  }
  const products = (await (await fetch(`${API_URL}/products`)).json()) as { price: number }[];

  let server;
  if (PROD) {
    if ((await busyPorts([app])).length) throw new Error(`--prod needs port ${app.port} free`);
    const logs = path.join(import.meta.dirname, "..", "bench-results", "logs");
    await mkdir(logs, { recursive: true });
    server = await startProd(app, logs);
  } else if (!(await reachable(baseUrl(app)))) {
    throw new Error(`web-react is not answering on :${app.port}; start it or pass --prod`);
  }

  const browser = await chromium.launch({ args: apiArgs(API_URL) });
  const failed: string[] = [];
  try {
    for (const strategy of selectedStrategies()) {
      try {
        await check(browser, strategy, products);
        console.log(`  ok    ${strategy}`);
      } catch (err) {
        failed.push(strategy);
        console.log(`  FAIL  ${strategy}\n${(err as Error).message.split("\n").slice(0, 12).join("\n")}`);
      }
    }
  } finally {
    await browser.close();
    if (server) await stopProd(app, server);
  }
  if (failed.length) throw new Error(`Cart behaviour differs for: ${failed.join(", ")}`);
}

main().catch((err) => {
  console.error((err as Error).message);
  process.exitCode = 1;
});
