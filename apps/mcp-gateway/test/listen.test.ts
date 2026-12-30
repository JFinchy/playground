/** Where the server listens, and that it will not share its port. Test ports: 3200-3204. */
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { connect, createServer } from "node:net";
import { networkInterfaces } from "node:os";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

/** The server as it runs for real, in its own process. */
function start(env: Record<string, string>) {
  const child = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: fileURLToPath(new URL("../", import.meta.url)),
    env: { ...process.env, HOST: undefined, GATEWAY_CONFIG: undefined, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  child.stdout.on("data", (chunk) => (output += chunk));
  child.stderr.on("data", (chunk) => (output += chunk));
  const exited = new Promise<number>((resolve) => child.once("exit", (code) => resolve(code ?? -1)));
  return {
    output: () => output,
    exit: (ms: number) =>
      Promise.race([exited, new Promise<null>((resolve) => setTimeout(resolve, ms, null).unref())]),
    async listening() {
      const deadline = Date.now() + 20_000;
      while (!/\/mcp/.test(output)) {
        assert.ok(child.exitCode === null && Date.now() < deadline, `did not start:\n${output}`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    },
    async stop() {
      child.kill("SIGTERM");
      await exited;
    },
  };
}

const reaches = (host: string, port: number) =>
  new Promise<boolean>((resolve) => {
    const socket = connect({ host, port, timeout: 2_000 });
    const done = (ok: boolean) => (socket.destroy(), resolve(ok));
    socket.once("connect", () => done(true)).once("error", () => done(false)).once("timeout", () => done(false));
  });

const external = Object.values(networkInterfaces())
  .flatMap((addresses) => addresses ?? [])
  .find((address) => address.family === "IPv4" && !address.internal)?.address;

test("listens on loopback only", { skip: !external && "no network interface" }, async () => {
  const server = start({ PORT: "3200" });
  try {
    await server.listening();
    assert.equal(await reaches("127.0.0.1", 3200), true);
    assert.equal(await reaches(external!, 3200), false, `reachable on ${external}:3200`);
  } finally {
    await server.stop();
  }
});

test("HOST chooses the address to listen on", async () => {
  const server = start({ PORT: "3201", HOST: "::1" });
  try {
    await server.listening();
    assert.equal(await reaches("::1", 3201), true);
    assert.equal(await reaches("127.0.0.1", 3201), false);
  } finally {
    await server.stop();
  }
});

// On macOS a 127.0.0.1 bind succeeds beside a wildcard or ::1 holder, and `localhost`
// then reaches whichever server the client's resolver picks.
for (const [who, address] of [["on 127.0.0.1", "127.0.0.1"], ["on ::1", "::1"], ["on every address", undefined]]) {
  test(`exits non-zero when its port is taken ${who}`, async () => {
    const holder = createServer();
    await new Promise<void>((resolve, reject) => holder.once("error", reject).listen(3202, address, resolve));
    const second = start({ PORT: "3202" });
    try {
      assert.equal(await second.exit(15_000), 1, second.output());
      assert.match(second.output(), /EADDRINUSE.*3202/);
    } finally {
      await second.stop();
      holder.close();
    }
  });
}
