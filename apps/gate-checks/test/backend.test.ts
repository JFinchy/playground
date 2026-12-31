import { get } from "node:http";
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

test("the stand-in catalogue survives a request target that is not a URL", async () => {
  const port = await freePort();
  const backend = await startBackend(port);
  try {
    // `fetch` would tidy the path up; this sends it as written.
    const status = await new Promise<number>((resolve, reject) => {
      get({ host: "127.0.0.1", port, path: "//" }, (res) => {
        res.resume();
        resolve(res.statusCode!);
      }).on("error", reject);
    });
    expect(status).toBe(404);
  } finally {
    await backend.stop();
  }
  // The package's default is minutes, and an unanswered request would sit through all of it.
}, 10_000);
