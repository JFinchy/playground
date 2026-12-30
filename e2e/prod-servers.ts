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

/** Any HTTP response at all, errors included: something holds the port. */
const answers = (url: string) =>
  fetch(url, { signal: AbortSignal.timeout(2500) }).then(
    () => true,
    () => false,
  );

/** Running builds and servers, so an interrupted run never leaves one behind. */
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

const cleanups = new Set<() => void>();

/**
 * Registers `cleanup` to run if the run is interrupted; returns its unregister.
 * It must be synchronous: the process exits right after, and no `finally` runs.
 */
export function onInterrupt(cleanup: () => void) {
  cleanups.add(cleanup);
  return () => void cleanups.delete(cleanup);
}

// SIGHUP: a closed terminal. Children are detached, so they would not get it.
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
  process.on(sig, () => {
    children.forEach(stopServer);
    cleanups.forEach((cleanup) => cleanup());
    process.exit(130);
  });
}

/** Runs `command` in the app's directory, output to a log file. */
function run(app: TargetApp, command: string, log: string): ChildProcess {
  const out = createWriteStream(log);
  const child = spawn(command, {
    cwd: path.join(REPO_ROOT, app.cwd),
    // The app's own env wins: the style lab's HMR timing runs a development server.
    env: { ...process.env, NODE_ENV: "production", ...app.prod.env },
    shell: true,
    detached: true,
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout!.pipe(out);
  child.stderr!.pipe(out);
  children.add(child);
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
  const build = run(app, app.prod.build, buildLog);
  const code = await new Promise<number | null>((resolve) => build.on("exit", resolve));
  children.delete(build);
  if (code !== 0) {
    throw new Error(`build failed (exit ${code}); see ${path.relative(process.cwd(), buildLog)}:\n${await tail(buildLog)}`);
  }

  const serveLog = path.join(logDir, `${stem}-serve.log`);
  // Builds take minutes: whoever answers now is another run's server, and would be measured as ours.
  if (await answers(baseUrl(app))) {
    throw new Error(`${app.name}: ${baseUrl(app)} is already answering; another server holds the port`);
  }
  const server = run(app, app.prod.serve, serveLog);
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
  if (server.exitCode !== null || server.signalCode !== null) {
    // Not thrown: the caller still has other servers to stop.
    console.error(`${app.name}: its server exited during the run, so these results are not trustworthy`);
    process.exitCode = 1;
  }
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
