import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { startProcess } from "../src/processes.js";

const running = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

test("a server that does not start in time is stopped, not left behind", async () => {
  const error: Error = await startProcess({
    name: "silent",
    cwd: fileURLToPath(new URL("..", import.meta.url)),
    entry: fileURLToPath(new URL("fixtures/never-ready.mjs", import.meta.url)),
    ports: [],
    env: {},
    ready: /listening/,
    logFile: "/dev/null",
    timeoutMs: 3_000,
  }).then(
    () => expect.fail("it started"),
    (reason) => reason,
  );
  expect(error.message).toMatch(/silent did not start/);
  const pid = Number(/pid (\d+)/.exec(error.message)?.[1]);
  expect(pid).toBeGreaterThan(0);
  const left = running(pid);
  if (left) process.kill(pid, "SIGKILL");
  expect(left).toBe(false);
});
