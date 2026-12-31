/** The small servers the browser tests start. Any web page can send them a request while they run. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { get } from "node:http";
import { createServer } from "node:net";
import path from "node:path";
import { test, type TestContext } from "node:test";

const ROOT = path.resolve(import.meta.dirname, "..");

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

/** `fetch` would tidy the path up; this sends it as written. */
const status = (port: number, target: string) =>
  new Promise<number>((resolve, reject) => {
    get({ host: "127.0.0.1", port, path: target }, (res) => {
      res.resume();
      resolve(res.statusCode!);
    }).on("error", reject);
  });

async function start(t: TestContext, args: (port: number) => string[]) {
  const port = await freePort();
  const child = spawn(process.execPath, args(port), { cwd: ROOT, stdio: "ignore" });
  t.after(() => void child.kill("SIGKILL"));
  for (const end = Date.now() + 10_000; Date.now() < end; await new Promise((r) => setTimeout(r, 50))) {
    if (await status(port, "/").catch(() => 0)) return port;
  }
  assert.fail("the server did not start");
}

for (const [name, args] of [
  ["stream-ui-leptos/scripts/serve.mjs", (port: number) => ["packages/stream-ui-leptos/scripts/serve.mjs", "e2e", String(port)]],
  ["webmcp/storefronts/api.mjs", (port: number) => ["packages/webmcp/storefronts/api.mjs", String(port)]],
] as const) {
  test(`${name} survives a request target that is not a URL`, async (t) => {
    const port = await start(t, args);
    assert.equal(await status(port, "//"), 404);
    assert.equal(await status(port, "//"), 404);
  });
}
