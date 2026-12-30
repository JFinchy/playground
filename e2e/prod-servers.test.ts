import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import type { TargetApp } from "./apps";
import { startProd, stopProd } from "./prod-servers";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

/** Answers with its NODE_ENV; `/exit` makes it quit, standing in for a server that died. */
const SERVER = `
const { createServer } = require("node:http");
createServer((req, res) => {
  res.end(String(process.env.NODE_ENV));
  if (req.url === "/exit") process.exit(1);
}).listen(Number(process.env.PORT), "127.0.0.1");
`;

async function freePort() {
  const probe = createServer().listen(0, "127.0.0.1");
  await once(probe, "listening");
  const { port } = probe.address() as { port: number };
  probe.close();
  return port;
}

async function fixture(env: Record<string, string> = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "prod-servers-"));
  await writeFile(path.join(dir, "server.cjs"), SERVER);
  const port = await freePort();
  const app: TargetApp = {
    name: "fixture",
    port,
    cwd: path.relative(REPO_ROOT, dir),
    command: "",
    routes: ["/"],
    startupMs: 10_000,
    prod: { build: "true", serve: "node server.cjs", env: { PORT: String(port), ...env } },
  };
  return { app, dir, url: `http://localhost:${port}/` };
}

test("an app's own NODE_ENV wins over the production default", async () => {
  for (const [env, expected] of [[{}, "production"], [{ NODE_ENV: "development" }, "development"]] as const) {
    const { app, dir, url } = await fixture(env);
    const server = await startProd(app, dir);
    try {
      assert.equal(await (await fetch(url)).text(), expected);
    } finally {
      await stopProd(app, server);
    }
  }
});

test("startProd refuses a port that another server already answers", async () => {
  const { app, dir } = await fixture();
  const other: Server = createServer((_, res) => res.end("someone else")).listen(app.port);
  await once(other, "listening");
  try {
    await assert.rejects(async () => {
      const server = await startProd(app, dir);
      await stopProd(app, server);
    }, /already answering/);
  } finally {
    other.close();
  }
});

test("stopProd fails the run when the server had already exited", async () => {
  const { app, dir, url } = await fixture();
  const server = await startProd(app, dir);
  const exited = once(server, "exit");
  await fetch(`${url}exit`).catch(() => {});
  await exited;
  const before = process.exitCode;
  try {
    await stopProd(app, server);
    assert.equal(process.exitCode, 1);
  } finally {
    process.exitCode = before ?? 0;
  }
});

/** A run that has edited a file and is in the middle of a build when it is interrupted. */
for (const signal of ["SIGINT", "SIGHUP"] as const) {
  test(`${signal} runs the cleanups and stops builds`, async () => {
    const { app, dir } = await fixture();
    const source = path.join(dir, "styles.css");
    const pidFile = path.join(dir, "build.pid");
    await writeFile(source, "edited");
    app.prod.build = `echo $$ > build.pid && sleep 30`;
    const script = path.join(dir, "run.mts");
    await writeFile(
      script,
      `import { writeFileSync } from "node:fs";
       import { onInterrupt, startProd } from ${JSON.stringify(path.join(import.meta.dirname, "prod-servers.ts"))};
       onInterrupt(() => writeFileSync(${JSON.stringify(source)}, "original"));
       await startProd(${JSON.stringify(app)}, ${JSON.stringify(dir)});`,
    );
    const run = spawn(process.execPath, ["--import", "tsx", script], { cwd: import.meta.dirname, stdio: "ignore" });
    let buildPid = 0;
    for (let i = 0; i < 100 && !buildPid; i++) {
      await new Promise((r) => setTimeout(r, 100));
      buildPid = Number(await readFile(pidFile, "utf8").catch(() => 0));
    }
    assert.ok(buildPid, "the build never started");
    run.kill(signal);
    await once(run, "exit");
    await new Promise((r) => setTimeout(r, 500));
    let alive = true;
    try {
      process.kill(-buildPid, 0);
      process.kill(-buildPid, "SIGKILL");
    } catch {
      alive = false;
    }
    assert.equal(alive, false, "the build was left running");
    assert.equal(await readFile(source, "utf8"), "original");
  });
}
