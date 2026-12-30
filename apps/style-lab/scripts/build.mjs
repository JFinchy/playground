/** Builds every engine into dist/<engine>. */
import { spawnSync } from "node:child_process";
import engines from "../engines.json" with { type: "json" };

for (const engine of engines) {
  const { status } = spawnSync("pnpm", ["exec", "vite", "build", "--logLevel", "warn"], {
    stdio: "inherit",
    env: { ...process.env, ENGINE: engine },
  });
  if (status !== 0) {
    console.error(`style-lab: ${engine} failed to build`);
    process.exit(status ?? 1);
  }
  console.log(`built ${engine}`);
}
