/**
 * Runs every workspace package's `test` script, in groups by what a machine needs for it, so a
 * new package is picked up without editing CI:
 *
 *   native   has a Cargo.toml or a mix.exs: needs that toolchain (and may need Chromium)
 *   browser  depends on Playwright: needs Chromium
 *   node     everything else
 *
 * A package in another group whose `test` needs no toolchain, but which has tests that do, names
 * them `test:native`: they run with the native group.
 *
 *   pnpm test:node | test:browser | test:native     (`pnpm test` is node + browser)
 *
 * One package at a time: several suites listen on fixed, overlapping ports.
 */
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

export const GROUPS = ["node", "browser", "native"] as const;
export type Group = (typeof GROUPS)[number];

export async function packageDirs(): Promise<string[]> {
  const dirs = [path.join(ROOT, "e2e")];
  for (const parent of ["apps", "packages"]) {
    for (const name of await readdir(path.join(ROOT, parent))) dirs.push(path.join(ROOT, parent, name));
  }
  return dirs.filter((dir) => existsSync(path.join(dir, "package.json"))).sort();
}

async function manifestOf(dir: string) {
  return JSON.parse(await readFile(path.join(dir, "package.json"), "utf8"));
}

/** `undefined` for a package with no tests. */
export async function groupOf(dir: string): Promise<Group | undefined> {
  const manifest = await manifestOf(dir);
  if (!manifest.scripts?.test) return undefined;
  if (["Cargo.toml", "mix.exs"].some((file) => existsSync(path.join(dir, file)))) return "native";
  // e2e has Playwright for its visual tools; its `test` is plain unit tests.
  if (manifest.name === "e2e") return "node";
  const deps = { ...manifest.dependencies, ...manifest.devDependencies };
  return deps["@playwright/test"] || deps.playwright ? "browser" : "node";
}

/** The turbo tasks to run for some groups, and the packages to run each one in. */
export async function turboRuns(wanted: readonly string[]) {
  const runs = { test: [] as string[], "test:native": [] as string[] };
  for (const dir of await packageDirs()) {
    const group = await groupOf(dir);
    const { name, scripts } = await manifestOf(dir);
    if (group && wanted.includes(group)) runs.test.push(name);
    if (scripts?.["test:native"] && wanted.includes("native")) runs["test:native"].push(name);
  }
  return Object.entries(runs).flatMap(([task, names]) => (names.length ? [{ task, names }] : []));
}

async function main(wanted: string[]) {
  const unknown = wanted.filter((group) => !(GROUPS as readonly string[]).includes(group));
  if (!wanted.length || unknown.length) {
    console.error(`usage: test-groups.ts <${GROUPS.join("|")}>...`);
    process.exit(2);
  }
  const runs = await turboRuns(wanted);
  if (!runs.length) {
    console.log(`No package in ${wanted.join(", ")} has tests.`);
    return;
  }
  let failed = 0;
  for (const { task, names } of runs) {
    // Loose env mode: turbo's strict mode would strip REQUIRE_RUST, CARGO_HOME and the like.
    const { status } = spawnSync(
      "pnpm",
      ["exec", "turbo", "run", task, "--concurrency=1", "--continue", "--env-mode=loose", ...names.map((n) => `--filter=${n}`)],
      { cwd: ROOT, stdio: "inherit" },
    );
    failed ||= status ?? 1;
  }
  process.exit(failed);
}

if (process.argv[1] === import.meta.filename) await main(process.argv.slice(2));
