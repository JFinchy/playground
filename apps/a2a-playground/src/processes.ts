/** mcp-techstore and mcp-gateway, run as they are from their own directories, stopped by PID. */
import { spawn, type ChildProcess } from "node:child_process";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";

const free = (port: number, host?: string) =>
  new Promise<void>((resolve, reject) => {
    const probe = createServer();
    probe.once("error", () => reject(new Error(`Port ${port} is already in use`)));
    probe.listen(port, host, () => probe.close(() => resolve()));
  });

export async function startApp(app: string, port: number, env: Record<string, string>): Promise<() => Promise<void>> {
  // Otherwise the readiness check below could be answered by whoever else holds the port.
  await free(port);
  await free(port, "127.0.0.1");
  const child: ChildProcess = spawn(process.execPath, ["--import", "tsx", "src/index.ts"], {
    cwd: fileURLToPath(new URL(`../../${app}/`, import.meta.url)),
    env: { ...process.env, ...env, PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  const keep = (chunk: Buffer) => (output = (output + chunk).slice(-4_000));
  child.stdout!.on("data", keep);
  child.stderr!.on("data", keep);

  const kill = () => void child.kill("SIGTERM");
  process.once("exit", kill);
  const stop = () =>
    new Promise<void>((resolve) => {
      process.off("exit", kill);
      if (child.exitCode !== null || child.signalCode !== null) return resolve();
      child.once("exit", () => resolve());
      kill();
    });

  const deadline = Date.now() + 20_000;
  while (Date.now() < deadline && child.exitCode === null) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`, { headers: { accept: "application/json" } });
      if (response.ok) return stop;
    } catch {
      // Not listening yet.
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  await stop();
  throw new Error(`${app} did not start on port ${port}:\n${output}`);
}
