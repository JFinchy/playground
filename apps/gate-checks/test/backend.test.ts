import { request } from "node:http";
import { createServer } from "node:net";
import { expect, test } from "vitest";
import { startBackend } from "../src/backend.js";

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer().listen(0, "127.0.0.1", () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => resolve(port));
    });
  });

test("the stand-in catalogue survives requests it cannot read", async () => {
  const port = await freePort();
  const backend = await startBackend(port);
  // `fetch` would tidy the path up; this sends it as written.
  const status = (path: string, body?: string) =>
    new Promise<number>((resolve, reject) => {
      const call = request({ host: "127.0.0.1", port, path, method: body === undefined ? "GET" : "POST" }, (res) => {
        res.resume();
        resolve(res.statusCode!);
      });
      call.on("error", reject);
      call.end(body);
    });
  try {
    expect(await status("//")).toBe(404);
    expect(await status("/rest/products/%")).toBe(400);
    expect(await status("/trpc/getProduct?input=nonsense")).toBe(400);
    expect(await status("/graphql", "nonsense")).toBe(400);
    expect(await status("/rest/health")).toBe(200);
  } finally {
    await backend.stop();
  }
  // The package's default is minutes, and an unanswered request would sit through all of it.
}, 10_000);
