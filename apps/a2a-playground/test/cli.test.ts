import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { fakeServer } from "./helpers.js";

/** `cli.ts` as a process of its own, on ports 3860-3866. */
function cli(t: TestContext, command: "chat" | "demo", env: Record<string, string> = {}) {
  const child = spawn(process.execPath, ["--import", "tsx", "src/cli.ts", command], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    env: { ...process.env, PORT: "3860", ...env },
    // A group of its own, so that whatever it leaves behind can be stopped with it.
    detached: true,
  });
  let output = "";
  let seen = 0;
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const exited = new Promise<number | string>((resolve) => child.once("exit", (code, signal) => resolve(code ?? signal!)));
  t.after(() => {
    try {
      process.kill(-child.pid!, "SIGKILL");
    } catch {
      // Nothing left of it.
    }
  });

  const within = async <T>(what: string, ms: number, ready: () => T | undefined): Promise<T> => {
    for (const end = Date.now() + ms; Date.now() < end; await new Promise((done) => setTimeout(done, 20))) {
      const value = ready();
      if (value !== undefined) return value;
    }
    assert.fail(`no ${what} within ${ms}ms. Output:\n${output}`);
  };
  let code: number | string | undefined;
  void exited.then((value) => (code = value));

  return {
    child,
    output: () => output,
    /** Waits for `pattern` in what was printed since the last match. */
    expect: (pattern: RegExp) =>
      within(String(pattern), 20_000, () => {
        const match = pattern.exec(output.slice(seen));
        if (match) seen += match.index + match[0].length;
        return match ?? undefined;
      }),
    send: (line: string) => void child.stdin.write(`${line}\n`),
    exit: () => within("exit", 10_000, () => code),
  };
}

const listening = async (port: number) =>
  fetch(`http://127.0.0.1:${port}/`).then(
    () => true,
    () => false,
  );

test("/quit ends the process", async (t) => {
  const run = cli(t, "chat");
  await run.expect(/> /);
  run.send("/quit");
  assert.equal(await run.exit(), 0);
});

test("prompts again after /cancel", async (t) => {
  const run = cli(t, "chat");
  await run.expect(/> /);
  run.send("/cancel");
  await run.expect(/no task to cancel/);
  await run.expect(/> /);
  run.send("buy a mouse");
  await run.expect(/Which one\?/);
  await run.expect(/> /);
  run.send("/cancel");
  await run.expect(/\[canceled\]/);
  await run.expect(/> /);
});

test("says once that a turn in flight was canceled, and prompts again", async (t) => {
  const run = cli(t, "chat");
  await run.expect(/> /);
  run.send("buy a mouse");
  await run.expect(/Which one\?/);
  run.send("2");
  await run.expect(/Reply yes, no, or a promo code\.\n> /);
  const before = run.output().length;
  // The store takes a moment over a promo code, which is the moment to cancel in.
  run.send("SAVE10\n/cancel");
  await run.expect(/\[canceled\]/);
  await run.expect(/> /);
  await new Promise((done) => setTimeout(done, 500));
  assert.equal(run.output().slice(before).match(/\[canceled\]/g)?.length, 1, run.output());
});

test("finishes the turns already typed when the input ends, then exits", async (t) => {
  const run = cli(t, "chat");
  run.child.stdin.end("buy a mouse\n2\nyes\n");
  assert.equal(await run.exit(), 0, run.output());
  assert.match(run.output(), /\[completed\] Confirmed/);
  assert.doesNotMatch(run.output(), /ERR_|Error:/);
});

test("stops the servers it started when it is terminated", async (t) => {
  const run = cli(t, "chat");
  await run.expect(/> /);
  assert.ok(await listening(3861), "the gateway is up");
  run.child.kill("SIGTERM");
  await run.exit();
  assert.deepEqual([await listening(3861), await listening(3862)], [false, false]);
});

const NO_STACK_TRACE = /\n\s+at /;

test("names the address that did not answer when the shopper is down", async (t) => {
  const run = cli(t, "chat", { A2A_SKIP: "shopper" });
  await run.expect(/> /);
  run.send("buy a mouse");
  await run.expect(/127\.0\.0\.1:3864 is unavailable/);
  await run.expect(/> /);
});

test("the demo says the shopper is down, without a stack trace", async (t) => {
  const run = cli(t, "demo", { A2A_SKIP: "shopper" });
  assert.equal(await run.exit(), 1, run.output());
  assert.match(run.output(), /127\.0\.0\.1:3864 is unavailable/);
  assert.doesNotMatch(run.output(), NO_STACK_TRACE);
});

test("the demo stops at the turn that failed", async (t) => {
  const run = cli(t, "demo", { A2A_SKIP: "checkout" });
  assert.equal(await run.exit(), 1, run.output());
  assert.match(run.output(), /\[failed\] No agent offers buy-product/);
  assert.doesNotMatch(run.output(), /> SAVE10/);
  assert.match(run.output(), /conversations\/[0-9a-f]+/, "the timeline is still printed");
});

test("names a port that is taken, without a stack trace", async (t) => {
  const other = await fakeServer(3860, (_req, res) => void res.end());
  t.after(() => other.stop());
  const run = cli(t, "demo");
  assert.equal(await run.exit(), 1, run.output());
  assert.match(run.output(), /3860/);
  assert.doesNotMatch(run.output(), NO_STACK_TRACE);
});

for (const [script, ...args] of [["src/index.ts"], ["src/cli.ts", "chat"]]) {
  test(`${script} stopped while still starting takes its servers with it`, async (t) => {
    const child = spawn(process.execPath, ["--import", "tsx", script!, ...args], {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      env: { ...process.env, PORT: "3870" },
      detached: true,
      stdio: "ignore",
    });
    t.after(() => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        // Nothing left of it.
      }
    });
    const exited = new Promise<number | string>((resolve) => child.once("exit", (code, signal) => resolve(code ?? signal!)));
    const until = async (what: string, ready: () => Promise<boolean>) => {
      for (const end = Date.now() + 20_000; Date.now() < end; await new Promise((done) => setTimeout(done, 20))) {
        if (await ready()) return;
      }
      assert.fail(what);
    };

    // mcp-techstore is up, the gateway and the agents are not.
    await until("mcp-techstore never listened", () => listening(3872));
    child.kill("SIGTERM");

    assert.equal(typeof (await exited), "number", "the signal killed it before it could clean up");
    await until("mcp-techstore outlived it", async () => !(await listening(3872)));
  });
}

// As the `dev` and `cli` scripts run them: the `tsx` command listens for signals too, and
// ends the process there and then if it finds no other listener.
for (const [script, ready, ...args] of [["src/index.ts", /shopper/], ["src/cli.ts", /> /, "chat"]] as const) {
  test(`${script} stopped under tsx finishes shutting down`, async (t) => {
    const temp = await mkdtemp(join(tmpdir(), "a2a-signal-"));
    const child = spawn("node_modules/.bin/tsx", [script, ...args], {
      cwd: fileURLToPath(new URL("../", import.meta.url)),
      env: { ...process.env, PORT: "3870", TMPDIR: temp },
      detached: true,
    });
    t.after(async () => {
      try {
        process.kill(-child.pid!, "SIGKILL");
      } catch {
        // Nothing left of it.
      }
      await rm(temp, { recursive: true, force: true });
    });
    let output = "";
    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));
    const exited = new Promise<number | string>((resolve) => child.once("exit", (code, signal) => resolve(code ?? signal!)));
    for (const end = Date.now() + 20_000; !ready.test(output); await new Promise((done) => setTimeout(done, 20))) {
      assert.ok(Date.now() < end, `never came up:\n${output}`);
    }

    child.kill("SIGTERM");

    assert.equal(await exited, script === "src/index.ts" ? 0 : 143, output);
    // The last thing `stop()` does is remove the directory holding the gateway's config.
    const left = (await readdir(temp)).filter((name) => name.startsWith("a2a-playground-"));
    assert.deepEqual(left, []);
  });
}
