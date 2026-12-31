/**
 * The two accessibility checks `pnpm a11y` runs: an axe-core scan of one page state, and a
 * keyboard-only walk of the cart. See README.md, "Accessibility", for what they cannot tell.
 */
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Locator, type Page } from "@playwright/test";

/** WCAG 2.2 A and AA, plus axe's best practices. No rule is disabled. */
export const AXE_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa", "best-practice"];

export interface Finding {
  rule: string;
  impact: string;
  help: string;
  url: string;
  /** Selectors of the failing elements, and what axe saw on each. */
  nodes: { target: string; why: string }[];
}

export interface Scan {
  violations: Finding[];
  /** Rules axe could not decide: each is for a person to check. */
  incomplete: string[];
}

export async function scan(page: Page): Promise<Scan> {
  // Some headers flash yellow for 300ms after a render, to show that it happened. Contrast is
  // judged on the page at rest, or the result would depend on when the scan lands.
  await expect(page.locator("header.bg-yellow-200")).toHaveCount(0);
  const { violations, incomplete } = await new AxeBuilder({ page }).withTags(AXE_TAGS).analyze();
  return {
    violations: violations.map((v) => ({
      rule: v.id,
      impact: v.impact ?? "unknown",
      help: v.help,
      url: v.helpUrl,
      nodes: v.nodes.map((n) => ({
        target: n.target.join(" "),
        why: (n.any[0] ?? n.all[0] ?? n.none[0])?.message ?? "",
      })),
    })),
    incomplete: incomplete.map((i) => i.id),
  };
}

// ------------------------------------------------------------- keyboard walk

interface Stop {
  /** Tag, label and text: enough to find the element in the source. */
  what: string;
  name: string;
  tag: string;
  offscreen: boolean;
  /** An outline or ring is drawn while it has focus. */
  indicated: boolean;
  inDialog: boolean;
  isBody: boolean;
}

/** The focused element. A string, because tsx wraps named functions in a helper the page lacks. */
const focused = (page: Page) =>
  page.evaluate(`(() => {
    const el = document.activeElement;
    if (!el || el === document.body || el === document.documentElement) return { isBody: true, what: "body" };
    const rect = el.getBoundingClientRect();
    const style = getComputedStyle(el);
    const name = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("placeholder") || "").replace(/\\s+/g, " ").trim();
    return {
      isBody: false,
      tag: el.tagName.toLowerCase(),
      name,
      what: el.tagName.toLowerCase() + " " + JSON.stringify(name.slice(0, 40)),
      offscreen: rect.right <= 0 || rect.left >= innerWidth || rect.bottom <= 0 || rect.top >= innerHeight,
      indicated: (style.outlineStyle !== "none" && parseFloat(style.outlineWidth) > 0) || style.boxShadow !== "none",
      inDialog: !!el.closest("[role=dialog], dialog"),
    };
  })()`) as Promise<Stop>;

/** Presses Tab until `wanted` has focus. */
async function tabTo(page: Page, what: string, wanted: (stop: Stop) => boolean): Promise<void> {
  for (let i = 0; i < 200; i++) {
    await page.keyboard.press("Tab");
    const stop = await focused(page);
    if (!stop.isBody && wanted(stop)) return;
  }
  throw new Error(`Tab never reached ${what}`);
}

/** Every stop in one trip round the page. */
async function tabCycle(page: Page): Promise<Stop[]> {
  const stops: Stop[] = [];
  for (let i = 0; i < 400; i++) {
    await page.keyboard.press("Tab");
    const stop = await focused(page);
    if (stop.isBody) break;
    stops.push(stop);
  }
  return stops;
}

const announced = (text: Locator) =>
  text.evaluate((el) => !!el.closest("[aria-live]:not([aria-live=off]), [role=status], [role=alert]"));

export interface Walk {
  /** Loads the home page with an empty cart, ready to be used. */
  home: () => Promise<void>;
}

/**
 * Buy something and check out the cart with the keyboard alone. Every step that fails is
 * reported, so one missing feature does not hide the next.
 */
export async function keyboardWalk(page: Page, { home }: Walk): Promise<string[]> {
  const problems: string[] = [];
  const step = async (name: string, run: () => Promise<void>) => {
    try {
      await run();
    } catch (err) {
      const why = (err as Error).message.replace(/\u001b\[[0-9;]*m/g, "").split("\n").filter(Boolean).slice(0, 3).join(" ");
      problems.push(`${name}: ${why}`);
    }
  };

  const badge = page.locator('button[aria-label="Open cart"] span');
  const dialog = page.getByRole("dialog", { name: "Shopping Cart" });
  const openButton = (s: Stop) => s.name === "Open cart";

  await home();
  await step("tab order", async () => {
    const stops = await tabCycle(page);
    const hidden = stops.filter((s) => s.offscreen).map((s) => s.what);
    expect(hidden, "focus goes to things that are off screen").toEqual([]);
    const unmarked = [...new Set(stops.filter((s) => !s.indicated).map((s) => s.what))];
    expect(unmarked, "no visible focus indicator").toEqual([]);
  });

  await home();
  await step("add to cart", async () => {
    await tabTo(page, "an Add button", (s) => s.tag === "button" && s.name === "Add");
    await page.keyboard.press("Enter");
    await expect(badge).toHaveText("1");
  });

  const open = async () => {
    await tabTo(page, "Open cart", openButton);
    await page.keyboard.press("Enter");
    await expect(dialog, "the cart is not a dialog named Shopping Cart").toBeInViewport();
    await expect.poll(async () => (await focused(page)).inDialog, { message: "focus did not move into the cart" }).toBe(true);
  };
  const closed = async () => {
    // Slid off screen, which `toBeHidden` would still count as visible.
    await expect(dialog, "the cart is still open").not.toBeInViewport();
    await expect.poll(async () => (await focused(page)).name, { message: "focus did not return to Open cart" }).toBe("Open cart");
  };

  await step("open cart", open);
  await step("focus stays in the open cart", async () => {
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press("Tab");
      const stop = await focused(page);
      expect(stop.isBody || stop.inDialog, `Tab left the cart for ${stop.what}`).toBe(true);
    }
  });
  await step("promo codes", async () => {
    const input = page.getByPlaceholder("Promo Code");
    await tabTo(page, "the promo code box", (s) => s.tag === "input");
    await page.keyboard.type("nope");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    const invalid = page.getByText("Invalid code");
    await expect(invalid).toBeVisible();
    expect(await announced(invalid), "Invalid code is not in a live region").toBe(true);
    await tabTo(page, "the promo code box", (s) => s.tag === "input");
    await input.selectText();
    await page.keyboard.type("SAVE10");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Enter");
    const applied = page.getByText("Code SAVE10 applied!");
    await expect(applied).toBeVisible();
    expect(await announced(applied), "the applied message is not in a live region").toBe(true);
  });
  await step("Escape closes the cart", async () => {
    await page.keyboard.press("Escape");
    await closed();
  });

  await home();
  await step("Close button", async () => {
    await open();
    await tabTo(page, "Close", (s) => s.name === "Close");
    await page.keyboard.press("Enter");
    await closed();
  });

  return problems;
}
