/** Child processes: started on a port known to be free, stopped by PID. */
import { spawn } from "node:child_process";
import { createWriteStream } from "node:fs";
import { connect } from "node:net";

const START_TIMEOUT_MS = 60_000;
const STOP_TIMEOUT_MS = 5_000;

export interface Started {
  name: string;
  pid: number;
  stop(): Promise<void>;
}

/**
 * Refuses a port someone is listening on. A server that lost the race for its port
 * would otherwise leave the checks talking to a stranger's process.
 */
export function assertPortFree(port: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const socket = connect({ port, host: "127.0.0.1" });
    socket.once("connect", () => {
      socket.destroy();
      reject(new Error(`Port ${port} is already in use; set GATE_CHECKS_PORT to a free block of 10`));
    });
    socket.once("error", () => resolve());
  });
}

export async function startProcess(options: {
  name: string;
  cwd: string;
  entry: string;
  ports: number[];
  env: Record<string, string>;
  /** Printed by the server once it listens. */
  ready: RegExp;
  logFile: string;
  timeoutMs?: number;
}): Promise<Started> {
  const { name, cwd, entry, ports, env, ready, logFile, timeoutMs = START_TIMEOUT_MS } = options;
  for (const port of ports) await assertPortFree(port);

  const child = spawn(process.execPath, ["--import", "tsx", entry], {
    cwd,
    // NODE_ENV is dropped: vitest sets it to "test", and the servers should behave as
    // they do under `pnpm dev`, where express puts stack traces in its error pages.
    env: { ...process.env, NODE_ENV: undefined, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const log = createWriteStream(logFile);
  let output = "";

  await new Promise<void>((resolve, reject) => {
    let timedOut = false;
    // Killed here: a caller that gets no `stop` handle has no other way to reach it.
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGKILL");
    }, timeoutMs);
    const read = (chunk: Buffer) => {
      log.write(chunk);
      if (output.length < 100_000) output += chunk.toString();
      if (ready.test(output)) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on("data", read);
    child.stderr.on("data", read);
    child.once("exit", (code) => {
      clearTimeout(timer);
      // Not `log.end()` here: output can still arrive until the pipes close.
      child.once("close", () => log.end());
      reject(new Error(`${name} ${timedOut ? "did not start" : `exited (${code})`}:\n${output}`));
    });
  });

  return {
    name,
    pid: child.pid!,
    stop: () =>
      new Promise((resolve) => {
        if (child.exitCode !== null || child.signalCode !== null) return resolve();
        const force = setTimeout(() => child.kill("SIGKILL"), STOP_TIMEOUT_MS);
        child.once("exit", () => {
          clearTimeout(force);
          log.end();
          resolve();
        });
        child.kill("SIGTERM");
      }),
  };
}

export function isAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}
