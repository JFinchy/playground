import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import test from "node:test";
import { chromium } from "@playwright/test";
import { apiArgs } from "./app-api";

/** A server that records what reaches it, readable from any origin like api-rest. */
async function recorder() {
  const seen: string[] = [];
  const server = createServer((req, res) => {
    if (req.method !== "OPTIONS") seen.push(`${req.method} ${req.url}`);
    res.writeHead(200, {
      "access-control-allow-origin": "*",
      "access-control-allow-headers": "content-type",
      "content-type": "text/html",
    });
    res.end("ok");
  }).listen(0);
  await once(server, "listening");
  const { port } = server.address() as AddressInfo;
  return { seen, server, url: `http://localhost:${port}` };
}

test("with no other API, the browser is launched as usual", () => {
  assert.deepEqual(apiArgs("http://localhost:3001"), []);
});

test("a page's calls to the hardcoded API reach API_URL instead, unload beacons included", async (t) => {
  // Stand-ins: nothing here goes near a real api-rest.
  const [hardcoded, mine, site] = [await recorder(), await recorder(), await recorder()];
  t.after(() => [hardcoded, mine, site].forEach((s) => (s.server.closeAllConnections(), s.server.close())));

  const browser = await chromium.launch({ args: apiArgs(mine.url, hardcoded.url) }).catch((err: Error) => {
    if (!/Executable doesn't exist/.test(err.message)) throw err;
  });
  if (!browser) return t.skip("Chromium is not installed: pnpm --filter e2e install:browsers");
  try {
    const page = await browser.newPage();
    await page.goto(site.url);
    // The shapes packages/types/src/telemetry.ts and the storefronts use.
    // A string: tsx wraps named functions in a helper the page does not have.
    await page.evaluate(`(async (api) => {
      const post = (path) => fetch(api + path, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: "[]",
        keepalive: true,
      }).catch(() => {});
      addEventListener("pagehide", () => void post("/on-pagehide"));
      await fetch(api + "/products");
      await post("/telemetry");
    })(${JSON.stringify(hardcoded.url)})`);
    await page.goto("about:blank");
    await page.waitForTimeout(500);
  } finally {
    await browser.close();
  }

  assert.deepEqual(hardcoded.seen, [], "something reached the hardcoded API");
  for (const call of ["GET /products", "POST /telemetry", "POST /on-pagehide"]) {
    assert.ok(mine.seen.includes(call), `${call} never reached API_URL: ${mine.seen.join(", ")}`);
  }
});
