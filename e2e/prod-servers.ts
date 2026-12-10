/**
 * Build an app and serve its production build on its usual port, using the
 * `prod` commands in apps.ts. Shared by `pnpm bench:prod` and `pnpm parity --prod`
 * (which is what CI runs).
 */
import { spawn, type ChildProcess } from "node:child_process";
import { createWriteStream } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { baseUrl, type TargetApp } from "./apps";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

export async function reachable(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(2500) });
    return res.status < 400;
  } catch {
    return false;
  }
}

/** Running prod servers, so Ctrl-C (or a crash) never leaves one on a port. */
const children = new Set<ChildProcess>();

function stopServer(child: ChildProcess) {
  children.delete(child);
  // detached: the child leads its own process group; signal the whole group
  // (pnpm -> vite, mix -> beam, ...), not just the shell.
  try {
    process.kill(-child.pid!, "SIGTERM");
  } catch {
    /* already gone */
  }
}

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, () => {
    children.forEach(stopServer);
    process.exit(130);
  });
}

/** Runs `command` in the app's directory, output to a log file. */
function run(app: TargetApp, command: string, log: string, background: boolean): ChildProcess {
  const out = createWriteStream(log);
  const child = spawn(command, {
    cwd: path.join(REPO_ROOT, app.cwd),
    env: { ...process.env, ...app.prod.env, NODE_ENV: "production" },
    shell: true,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout!.pipe(out);
  child.stderr!.pipe(out);
  if (background) children.add(child);
  return child;
}

async function tail(file: string, lines = 15) {
  const text = await readFile(file, "utf8").catch(() => "");
  return text.trimEnd().split("\n").slice(-lines).join("\n");
}

/**
 * Builds the app and starts its production server; resolves once it answers.
 * Logs go to `<logDir>/<app>-build.log` and `<logDir>/<app>-serve.log`.
 */
export async function startProd(app: TargetApp, logDir: string): Promise<ChildProcess> {
  const stem = app.name.replace(/^web-/, "");
  const buildLog = path.join(logDir, `${stem}-build.log`);
  const code = await new Promise<number | null>((resolve) =>
    run(app, app.prod.build, buildLog, false).on("exit", resolve),
  );
  if (code !== 0) {
    throw new Error(`build failed (exit ${code}); see ${path.relative(process.cwd(), buildLog)}:\n${await tail(buildLog)}`);
  }

  const serveLog = path.join(logDir, `${stem}-serve.log`);
  const server = run(app, app.prod.serve, serveLog, true);
  let exited = false;
  server.on("exit", () => (exited = true));
  const deadline = Date.now() + (app.startupMs ?? 120_000);
  while (!(await reachable(baseUrl(app)))) {
    if (exited || Date.now() > deadline) {
      stopServer(server);
      throw new Error(
        `server ${exited ? "exited" : "did not answer in time"}; see ${path.relative(process.cwd(), serveLog)}:\n${await tail(serveLog)}`,
      );
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  return server;
}

/** Stops the server and waits until its port is free again. */
export async function stopProd(app: TargetApp, server: ChildProcess) {
  stopServer(server);
  const deadline = Date.now() + 15_000;
  while ((await reachable(baseUrl(app))) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 250));
  }
}

/** The apps in `apps` whose port already answers (`--prod` needs them all free). */
export async function busyPorts(apps: TargetApp[]): Promise<string[]> {
  const busy = [];
  for (const app of apps) if (await reachable(baseUrl(app))) busy.push(`${app.name} (:${app.port})`);
  return busy;
}
