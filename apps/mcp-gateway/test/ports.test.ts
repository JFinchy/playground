/**
 * A test file that cannot have one of its ports must say so and exit. It once hung:
 * what had already started kept the process alive.
 */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { connect, createServer } from "node:net";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL("../", import.meta.url));

/** Runs one test file in its own process group, killed whole if it does not end. */
function run(file: string): Promise<{ code: number | null; output: string }> {
  const child = spawn(process.execPath, ["--import", "tsx", `test/${file}`], {
    cwd,
    env: { ...process.env, NODE_TEST_CONTEXT: undefined },
    stdio: ["ignore", "pipe", "pipe"],
    detached: true,
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const timer = setTimeout(() => process.kill(-child.pid!, "SIGKILL"), 20_000);
  return new Promise((resolve) =>
    child.once("close", (code) => {
      clearTimeout(timer);
      resolve({ code, output });
    }),
  );
}

const listening = (port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ port, host: "127.0.0.1" });
    socket.once("connect", () => (socket.destroy(), resolve(true))).once("error", () => resolve(false));
  });

const TAKEN = [
  { what: "its gateway's", file: "subscriptions.test.ts", port: 3560 },
  { what: "a fake upstream's", file: "subscriptions.test.ts", port: 3582 },
  { what: "one dummy's, after other things have started,", file: "aggregate.test.ts", port: 3342 },
  { what: "the one it expects to find dead", file: "trace.test.ts", port: 3599 },
];

for (const { what, file, port } of TAKEN) {
  test(`fails with a clear message when ${what} port is taken`, { timeout: 40_000 }, async () => {
    const holder = createServer((socket) => socket.destroy());
    await new Promise<void>((resolve, reject) => holder.once("error", reject).listen(port, "127.0.0.1", resolve));
    try {
      const { code, output } = await run(file);
      assert.ok(code !== null, `${file} hung:\n${output.slice(-2_000)}`);
      assert.notEqual(code, 0);
      assert.match(output, new RegExp(`Port ${port} is already in use`));
      // Nothing it started outlives it: the first dummy of each set, and the first fake upstream.
      for (const started of [3330, 3340, 3581]) assert.equal(await listening(started), false, `left port ${started} open`);
    } finally {
      holder.close();
    }
  });
}
