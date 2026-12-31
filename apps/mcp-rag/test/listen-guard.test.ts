/** Where the server listens, and that it will not share its port. Test ports: 3205-3209. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { rmSync } from "node:fs";
import { createServer } from "node:net";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import express from "express";
import { listen } from "../src/listen.js";
import { tempDir } from "./helpers.js";

const holders: [string, string | undefined][] = [
  ["on 127.0.0.1", "127.0.0.1"],
  ["on ::1", "::1"],
  ["on every address", undefined],
];

async function held(port: number, address: string | undefined) {
  const holder = createServer();
  await new Promise<void>((resolve, reject) => holder.once("error", reject).listen(port, address, resolve));
  return holder;
}

// The real entry point. It must give up before the slow indexing, so fetch is cut: a
// server that gets as far as the model fails here instead of downloading it.
for (const [who, address] of holders) {
  test(`exits non-zero when its port is taken ${who}`, async () => {
    const holder = await held(3205, address);
    const data = tempDir();
    const noNetwork = "data:text/javascript,globalThis.fetch=()=>{throw new Error('no network in this test')}";
    const child = spawn(process.execPath, ["--import", "tsx", "--import", noNetwork, "src/index.ts"], {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      env: {
        ...process.env,
        PORT: "3205",
        HOST: undefined,
        RAG_INDEX: join(data, "index.db"),
        MODEL_CACHE_DIR: join(data, "models"),
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const timer = setTimeout(() => child.kill("SIGKILL"), 20_000);
    try {
      const code = await new Promise((resolve) => child.once("close", resolve));
      assert.equal(code, 1, output);
      assert.match(output, /EADDRINUSE.*3205/);
      assert.doesNotMatch(output, /Indexing/);
    } finally {
      clearTimeout(timer);
      holder.close();
      rmSync(data, { recursive: true, force: true });
    }
  });
}

// Indexing takes a while, so the port is looked at again when the server binds.
for (const [who, address] of holders) {
  test(`listen refuses a port taken ${who}`, async () => {
    const holder = await held(3206, address);
    try {
      // A server that wrongly starts is closed, or it would keep the test run alive.
      const started = listen(express(), "127.0.0.1", 3206).then((server) => void server.close());
      await assert.rejects(started, /EADDRINUSE.*3206/);
    } finally {
      holder.close();
    }
  });
}

test("listen binds the address it is given", async () => {
  const server = await listen(express(), "127.0.0.1", 3207);
  try {
    assert.equal((server.address() as { address: string }).address, "127.0.0.1");
  } finally {
    server.close();
  }
});
