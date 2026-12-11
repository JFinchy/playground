/**
 * Probes the GPUI storefront (apps/web-gpui), which draws into one <canvas> and
 * has no DOM for the usual harness to read. Reports what that leaves a test
 * tool: the page's DOM and accessibility tree, whether `getByRole` finds the
 * Add button, which GPU backend GPUI picked, the time to its first frames,
 * and whether a click by coordinates lands (read back through a wasm export).
 *
 *   trunk serve --release --port 4008 --no-autoreload   # in apps/web-gpui
 *   pnpm --filter e2e exec tsx scripts/gpui-probe.ts [runs] [--webgl] [--shots]
 *
 * --webgl launches Chromium without WebGPU, to check GPUI's WebGL2 fallback.
 * --shots writes docs/images/gpui-storefront.png (1280x900) and drawer and
 * product-page screenshots to e2e/gpui-probe/.
 */
import { chromium, type Page } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import path from "node:path";

const URL = "http://localhost:4008/";
const VIEWPORT = { width: 1280, height: 900 };
const REPO = path.resolve(import.meta.dirname, "..", "..");
const OUT = path.join(import.meta.dirname, "..", "gpui-probe");

const args = process.argv.slice(2);
const runs = Number(args.find((a) => /^\d+$/.test(a)) ?? 5);
const webgl = args.includes("--webgl");
const shots = args.includes("--shots");

// Same coordinates as web-vanilla's layout at 1280px (first card's Add button,
// the header cart button), which the GPUI app reproduces.
const FIRST_ADD = { x: 264, y: 417 };
const OPEN_CART = { x: 1244, y: 32 };

type Bindings = { cart_count(): number; product_count(): number };
const wasm = (page: Page, fn: keyof Bindings) =>
  page.evaluate((f) => (window as unknown as { wasmBindings?: Bindings }).wasmBindings?.[f]() ?? -1, fn);

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const range = (xs: number[]) => `${median(xs).toFixed(0)} (${Math.min(...xs).toFixed(0)}–${Math.max(...xs).toFixed(0)})`;

const browser = await chromium.launch({
  // Headless Chromium only exposes WebGPU with these; without them GPUI falls back to WebGL2.
  args: webgl ? [] : ["--enable-unsafe-webgpu", "--enable-features=Vulkan,WebGPU", "--use-angle=metal"],
});

async function open(): Promise<{ page: Page; logs: string[] }> {
  const context = await browser.newContext({ viewport: VIEWPORT, deviceScaleFactor: 1 });
  const page = await context.newPage();
  const logs: string[] = [];
  page.on("console", (m) => logs.push(`${m.type()}: ${m.text()}`));
  page.on("pageerror", (e) => logs.push(`pageerror: ${e.message}`));
  await page.goto(URL);
  await page.waitForFunction(
    () => performance.getEntriesByName("gpui:products-frame").length > 0,
    undefined,
    { timeout: 30_000 },
  );
  return { page, logs };
}

const timing = { first: [] as number[], products: [] as number[], wasm: [] as number[], click: [] as number[] };

for (let i = 0; i < runs; i++) {
  const { page, logs } = await open();
  // No named helper functions inside evaluate(): tsx wraps them in `__name()`,
  // which does not exist in the page.
  const t = await page.evaluate(() => ({
    first: performance.getEntriesByName("gpui:first-frame")[0]?.startTime ?? NaN,
    products: performance.getEntriesByName("gpui:products-frame")[0]?.startTime ?? NaN,
    wasm:
      (performance.getEntriesByType("resource").find((e) => e.name.endsWith(".wasm")) as PerformanceResourceTiming | undefined)
        ?.responseEnd ?? NaN,
  }));
  timing.first.push(t.first);
  timing.products.push(t.products);
  timing.wasm.push(t.wasm);

  // Click Add by coordinates and time it to the next frame GPUI draws.
  const before = await wasm(page, "cart_count");
  const t0 = Date.now();
  await page.mouse.click(FIRST_ADD.x, FIRST_ADD.y);
  await page.waitForFunction((n) => (window as unknown as { wasmBindings: Bindings }).wasmBindings.cart_count() > n, before);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
  timing.click.push(Date.now() - t0);

  if (i === 0) {
    console.log("console:\n  " + logs.filter((l) => !l.includes("[vite]")).join("\n  "));
    console.log(`products in grid: ${await wasm(page, "product_count")}, cart after one click: ${await wasm(page, "cart_count")}`);

    const dom = await page.evaluate(() =>
      [...document.body.querySelectorAll("*")].map((e) => {
        const el = e as HTMLElement;
        return `<${el.tagName.toLowerCase()}${el.getAttribute("role") ? ` role=${el.getAttribute("role")}` : ""}${el.getAttribute("aria-hidden") ? " aria-hidden" : ""}> ${el.getBoundingClientRect().width}x${el.getBoundingClientRect().height}`;
      }),
    );
    console.log("DOM under <body>:\n  " + dom.join("\n  "));
    console.log("ARIA snapshot of <body>:\n" + (await page.locator("body").ariaSnapshot()));
    console.log(`getByRole('button', { name: 'Add' }): ${await page.getByRole("button", { name: "Add" }).count()} match(es)`);
    console.log(`getByText('Tech Gadget 1'): ${await page.getByText("Tech Gadget 1").count()} match(es)`);

    const cdp = await page.context().newCDPSession(page);
    const { nodes } = (await cdp.send("Accessibility.getFullAXTree")) as {
      nodes: { role?: { value?: string }; name?: { value?: string }; ignored?: boolean }[];
    };
    const named = nodes.filter((n) => !n.ignored).map((n) => `${n.role?.value ?? "?"} "${n.name?.value ?? ""}"`);
    console.log(`Chromium accessibility tree (${nodes.length} nodes, unignored):\n  ${named.join("\n  ")}`);
    console.log(`crossOriginIsolated: ${await page.evaluate(() => crossOriginIsolated)}`);

    if (shots) {
      await mkdir(OUT, { recursive: true });
      // Fresh page with an empty cart for the home screenshot.
      const { page: home } = await open();
      await home.evaluate(() => localStorage.clear());
      await home.reload();
      await home.waitForFunction(() => performance.getEntriesByName("gpui:products-frame").length > 0);
      await home.waitForTimeout(2500); // remote images
      await home.mouse.click(FIRST_ADD.x, FIRST_ADD.y);
      await home.mouse.move(640, 880);
      await home.waitForTimeout(300);
      await home.screenshot({ path: path.join(REPO, "docs/images/gpui-storefront.png") });

      await home.mouse.click(OPEN_CART.x, OPEN_CART.y);
      await home.waitForTimeout(500);
      await home.screenshot({ path: path.join(OUT, "drawer.png") });
      // Promo code: focus the field, type, Enter, wait out the fake 1 s check.
      await home.mouse.click(1050, 707);
      await home.keyboard.type("save10");
      await home.keyboard.press("Enter");
      await home.waitForTimeout(1300);
      await home.screenshot({ path: path.join(OUT, "drawer-promo.png") });
      // Backdrop closes the drawer.
      await home.mouse.click(200, 500);
      await home.waitForTimeout(500);
      await home.screenshot({ path: path.join(OUT, "drawer-closed.png") });
      // Title opens the product page (in-app route, URL updated).
      await home.mouse.click(80, 318);
      await home.waitForTimeout(2000);
      console.log(`after clicking the first title: ${home.url()}`);
      await home.screenshot({ path: path.join(OUT, "product.png") });
      await home.close();
    }
  }
  await page.context().close();
}

console.log(`\n${runs} runs, ${webgl ? "WebGPU disabled" : "WebGPU flags on"}, ms from navigation start, median (min–max):`);
console.log(`  .wasm downloaded:            ${range(timing.wasm)}`);
console.log(`  first frame (empty grid):    ${range(timing.first)}`);
console.log(`  first frame with products:   ${range(timing.products)}`);
console.log(`  Add click -> next frame:     ${range(timing.click)} (includes Playwright round trips)`);
await browser.close();
