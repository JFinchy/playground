/** Guards on how the repo is wired, for mistakes no single app's build reports. */
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { APPS } from "./apps";
import { GROUPS, groupOf, packageDirs } from "./test-groups";

const ROOT = path.resolve(import.meta.dirname, "..");

/** Relative modules that `entry` loads before it runs: static imports only, not `import()`. */
async function eagerModules(entry: string, seen = new Set<string>()) {
  if (seen.has(entry)) return seen;
  seen.add(entry);
  const source = await readFile(entry, "utf8");
  for (const [, from] of source.matchAll(/^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?['"](\.[^'"]+)['"]/gm)) {
    const base = path.resolve(path.dirname(entry), from);
    const file = [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`].find(
      (f) => /\.[cm]?[jt]sx?$/.test(f) && existsSync(f),
    );
    if (file) await eagerModules(file, seen);
  }
  return seen;
}

test("nothing web-react loads eagerly runs a loop at import time", async () => {
  const src = path.join(ROOT, "apps/web-react/src");
  const modules = await eagerModules(path.join(src, "main.tsx"));
  assert.ok(modules.size > 5, "the import walk found nothing");
  const blocking = [];
  for (const file of modules) {
    // Unindented: module level.
    if (/^(while|for)\s*\(/m.test(await readFile(file, "utf8"))) blocking.push(path.relative(src, file));
  }
  assert.deepEqual(blocking, []);
});

test("nothing web-react loads eagerly starts a timer at import time", async () => {
  const src = path.join(ROOT, "apps/web-react/src");
  const ticking = [];
  for (const file of await eagerModules(path.join(src, "main.tsx"))) {
    if (/^(?:(?:const|let|var)\s+\w+\s*=\s*)?set(?:Interval|Timeout)\(/m.test(await readFile(file, "utf8"))) {
      ticking.push(path.relative(src, file));
    }
  }
  assert.deepEqual(ticking, []);
});

test("web-react keeps its dashboards out of what it loads eagerly", async () => {
  const src = path.join(ROOT, "apps/web-react/src");
  const eager = [...(await eagerModules(path.join(src, "main.tsx")))].map((file) => path.relative(src, file));
  assert.ok(existsSync(path.join(src, "components/GatewayDashboard.tsx")), "the gateway view has moved");
  assert.deepEqual(eager.filter((file) => /dashboard|gateway/i.test(file)), []);
});

test("web-next has an error boundary for the server components that fetch", () => {
  assert.ok(existsSync(path.join(ROOT, "apps/web-next/src/app/error.tsx")));
});

test("every TypeScript workspace package is typechecked in CI", async () => {
  const unchecked = [];
  for (const group of ["apps", "packages"]) {
    for (const name of await readdir(path.join(ROOT, group))) {
      const manifest = path.join(ROOT, group, name, "package.json");
      if (!existsSync(manifest) || !existsSync(path.join(ROOT, group, name, "src"))) continue;
      const files = await readdir(path.join(ROOT, group, name, "src"), { recursive: true });
      const scripts = JSON.parse(await readFile(manifest, "utf8")).scripts ?? {};
      // web-svelte checks with svelte-check under `lint`; web-next type checks as part of `build`.
      const checked = scripts.typecheck || scripts.lint?.includes("svelte-check") || scripts.build?.includes("next build");
      if (files.some((f) => /\.tsx?$/.test(f)) && !checked && !scripts.build?.includes("tsc")) unchecked.push(name);
    }
  }
  assert.deepEqual(unchecked, []);
});

/** A package directory holding only what `groupOf` reads. */
async function fakePackage(manifest: object, file?: string) {
  const dir = await mkdtemp(path.join(tmpdir(), "group-"));
  await writeFile(path.join(dir, "package.json"), JSON.stringify(manifest));
  if (file) await writeFile(path.join(dir, file), "");
  return dir;
}

test("a new package's tests land in the right CI job without editing anything", async () => {
  const tests = { test: "node --test" };
  const cases = [
    [await fakePackage({ name: "plain", scripts: tests }), "node"],
    [await fakePackage({ name: "solid", scripts: tests, devDependencies: { "@playwright/test": "1" } }), "browser"],
    [await fakePackage({ name: "driver", scripts: tests, devDependencies: { playwright: "1" } }), "browser"],
    [await fakePackage({ name: "crate", scripts: tests, devDependencies: { "@playwright/test": "1" } }, "Cargo.toml"), "native"],
    [await fakePackage({ name: "beam", scripts: tests }, "mix.exs"), "native"],
    [await fakePackage({ name: "untested", scripts: {} }), undefined],
  ] as const;
  try {
    for (const [dir, group] of cases) assert.equal(await groupOf(dir), group, dir);
  } finally {
    await Promise.all(cases.map(([dir]) => rm(dir, { recursive: true })));
  }
});

// Without a manifest and a `test` script, test-groups.ts does not see a project and CI skips it.
test("every Elixir project's tests are run by the native group", async () => {
  const unrun = [];
  for (const parent of ["apps", "packages"]) {
    for (const name of await readdir(path.join(ROOT, parent))) {
      const dir = path.join(ROOT, parent, name);
      if (!existsSync(path.join(dir, "mix.exs"))) continue;
      if (!existsSync(path.join(dir, "package.json")) || (await groupOf(dir)) !== "native") unrun.push(name);
    }
  }
  assert.deepEqual(unrun, []);
});

// The apps `test:storefronts` leaves out by default need Rust and Elixir, so only a job asks for them.
test("CI runs the WebMCP tests of the storefronts that are opt-in", async () => {
  const jobs = (await ciJobs()).filter((job) => job.includes("WEBMCP_APPS"));
  assert.equal(jobs.length, 1);
  assert.match(jobs[0]!, /WEBMCP_APPS: web-leptos,web-phoenix\n/);
  assert.match(jobs[0]!, /pnpm --filter @techstore\/webmcp test:storefronts/);
  for (const toolchain of ["dtolnay/rust-toolchain", "trunk@", "erlef/setup-beam", "playwright install"]) {
    assert.ok(jobs[0]!.includes(toolchain), `the job has no ${toolchain}`);
  }
});

/** ci.yml's jobs, each as its own text. */
async function ciJobs() {
  const yaml = await readFile(path.join(ROOT, ".github/workflows/ci.yml"), "utf8");
  return yaml.slice(yaml.indexOf("\njobs:\n")).split(/\n(?=  [\w-]+:\n)/).slice(1);
}

test("CI runs every test group, with a browser where the group may need one", async () => {
  const jobs = await ciJobs();
  for (const group of GROUPS) {
    const job = jobs.find((text) => text.includes(`pnpm test:${group}`));
    assert.ok(job, `no CI job runs pnpm test:${group}`);
    if (group !== "node") assert.match(job, /playwright install/, `the ${group} job installs no browser`);
  }
  const scripts = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8")).scripts;
  for (const group of GROUPS) assert.ok(scripts[`test:${group}`], `no root script test:${group}`);
});

test("turbo restores every directory a vite build writes", async () => {
  const { tasks } = JSON.parse(await readFile(path.join(ROOT, "turbo.json"), "utf8"));
  const missed = [];
  for (const dir of await packageDirs()) {
    for (const config of ["vite.config.ts", "demo/vite.config.ts"]) {
      const file = path.join(dir, config);
      if (!existsSync(file)) continue;
      const out = /outDir:\s*["'`](?:\.\.\/)*([\w-]+)/.exec(await readFile(file, "utf8"))?.[1];
      if (out && !tasks.build.outputs.includes(`${out}/**`)) missed.push(`${path.relative(ROOT, dir)}: ${out}`);
    }
  }
  assert.deepEqual(missed, []);
});

test("turbo restores what a SvelteKit build writes", async () => {
  const { tasks } = JSON.parse(await readFile(path.join(ROOT, "turbo.json"), "utf8"));
  for (const dir of await packageDirs()) {
    const manifest = JSON.parse(await readFile(path.join(dir, "package.json"), "utf8"));
    if (!manifest.devDependencies?.["@sveltejs/kit"]) continue;
    const outputs = tasks[`${manifest.name}#build`]?.outputs ?? tasks.build.outputs;
    assert.ok(outputs.includes(".svelte-kit/**"), `${manifest.name}: a cache hit would not restore .svelte-kit`);
  }
});

test("pnpm dev and dev:all start every API", async () => {
  const { scripts } = JSON.parse(await readFile(path.join(ROOT, "package.json"), "utf8"));
  const apis = (await readdir(path.join(ROOT, "apps"))).filter((name) => name.startsWith("api-"));
  for (const script of ["dev", "dev:all"]) {
    assert.deepEqual(apis.filter((api) => !scripts[script].split(" ").includes(api)), [], script);
  }
});

// Turbo drops variables it is not told about, and the check would then skip and pass.
test("turbo passes through the variables that make a missing toolchain fail", async () => {
  const { globalPassThroughEnv = [] } = JSON.parse(await readFile(path.join(ROOT, "turbo.json"), "utf8"));
  for (const name of ["REQUIRE_RUST", "REQUIRE_ELIXIR"]) assert.ok(globalPassThroughEnv.includes(name), name);
});

test("CI fails on an accessibility violation in any DOM storefront", async () => {
  const parity = (await ciJobs()).find((text) => text.includes("pnpm parity"))!;
  const steps = parity.split(/\n(?=      - )/).filter((step) => step.includes("pnpm a11y"));
  assert.ok(steps.length, "no step runs pnpm a11y");
  assert.deepEqual(steps.filter((step) => step.includes("continue-on-error")), []);
  // A step without APPS= runs them all.
  const appsIn = (step: string) =>
    /APPS=([\w,-]+)/.exec(step)?.[1]?.split(",") ?? APPS.map((app) => app.name);
  assert.deepEqual([...new Set(steps.flatMap(appsIn))].sort(), APPS.map((app) => app.name).sort());
});

test("turbo never answers a typecheck or lint from cache", async () => {
  const { stdout } = await promisify(execFile)("pnpm", ["exec", "turbo", "run", "typecheck", "lint", "build", "--dry=json"], {
    cwd: ROOT,
    maxBuffer: 50 * 1024 * 1024,
  });
  const run = JSON.parse(stdout);
  type Task = { taskId: string; task: string; command: string; resolvedTaskDefinition: { cache: boolean } };
  const tasks: Task[] = run.tasks.filter((t: Task) => t.command !== "<NONEXISTENT>");

  // They read dependencies' sources, files imported by relative path and generated clients,
  // none of which a task's hash can be relied on to cover.
  const checks = tasks.filter((t) => t.task === "typecheck" || t.task === "lint");
  assert.ok(checks.length > 10, "the dry run listed no checks");
  assert.deepEqual(checks.filter((t) => t.resolvedTaskDefinition.cache !== false).map((t) => t.taskId), []);
  // Its `tsc` reads the styled-system that panda generates.
  assert.equal(tasks.find((t) => t.taskId === "style-lab#build")?.resolvedTaskDefinition.cache, false);
  // Builds are still cached, and most extend the root config.
  assert.ok("tsconfig.json" in run.globalCacheInputs.files, "the shared tsconfig is not hashed");
});

test("a tsc task that reads another package without depending on it is never cached", async () => {
  const exec = promisify(execFile);
  const options = { cwd: ROOT, maxBuffer: 50 * 1024 * 1024 };
  const tracked = (await exec("git", ["ls-files"], options)).stdout.split("\n");
  const run = JSON.parse((await exec("pnpm", ["exec", "turbo", "run", "typecheck", "build", "--dry=json"], options)).stdout);

  const packages = await Promise.all(
    (await packageDirs()).map(async (dir) => ({
      dir: path.relative(ROOT, dir),
      manifest: JSON.parse(await readFile(path.join(dir, "package.json"), "utf8")),
    })),
  );
  const owner = (file: string) => packages.find(({ dir }) => file.startsWith(`${dir}/`));
  /** What a package's hash covers: itself and its workspace dependencies, all the way down. */
  const covered = (name: string, seen = new Set<string>()) => {
    if (seen.has(name)) return seen;
    seen.add(name);
    const manifest = packages.find((p) => p.manifest.name === name)?.manifest;
    for (const [dep, version] of Object.entries({ ...manifest?.dependencies, ...manifest?.devDependencies })) {
      if (String(version).startsWith("workspace:")) covered(dep, seen);
    }
    return seen;
  };

  const reaching = new Set<(typeof packages)[number]>();
  for (const file of tracked.filter((f) => /\.([cm]?[jt]sx?|svelte)$/.test(f))) {
    const from = owner(file);
    if (!from) continue;
    const source = await readFile(path.join(ROOT, file), "utf8");
    for (const [, specifier] of source.matchAll(/(?:\bfrom\s+|\bimport\s*\(\s*|^\s*import\s+)['"](\.\.?\/[^'"]+)['"]/gm)) {
      const to = owner(path.posix.join(path.posix.dirname(file), specifier));
      if (to && !covered(from.manifest.name).has(to.manifest.name)) reaching.add(from);
    }
  }
  assert.ok(reaching.size > 0, "the import walk found nothing");

  const stale = [];
  for (const { manifest } of reaching) {
    for (const name of ["typecheck", "build"]) {
      if (!manifest.scripts?.[name]?.includes("tsc")) continue;
      const task = run.tasks.find((t: { taskId: string }) => t.taskId === `${manifest.name}#${name}`);
      if (task.resolvedTaskDefinition.cache !== false) stale.push(task.taskId);
    }
  }
  assert.deepEqual(stale.sort(), []);
});

test("every package with Rust tests has a test script, so a CI job runs them", async () => {
  const unrun = [];
  for (const dir of await packageDirs()) {
    if (!existsSync(path.join(dir, "Cargo.toml"))) continue;
    const sources = (await readdir(path.join(dir, "src"), { recursive: true })).filter((file) => file.endsWith(".rs"));
    const tested = await Promise.all(sources.map(async (file) => /^\s*#\[test\]/m.test(await readFile(path.join(dir, "src", file), "utf8"))));
    if (tested.includes(true) && !(await groupOf(dir))) unrun.push(path.relative(ROOT, dir));
  }
  assert.deepEqual(unrun, []);
});

// The Elixir scripts check the lock, which proves nothing if an earlier step has rewritten it.
test("CI never fetches Elixir dependencies in a way that rewrites a lock file", async () => {
  const workflow = await readFile(path.join(ROOT, ".github/workflows/ci.yml"), "utf8");
  assert.deepEqual(workflow.match(/mix deps\.get(?! --check-locked)[^\n]*/g), null);
});

test("the README's line total agrees with the table above it", async () => {
  const readme = await readFile(path.join(ROOT, "README.md"), "utf8");
  const section = readme.slice(readme.indexOf("### Codebase"));
  const stated = /About ([\d,]+) lines in total/.exec(section)!;
  const sum = [...section.slice(0, stated.index).matchAll(/\| `[^`]+` \| ([\d,]+) /g)].reduce(
    (total, [, lines]) => total + Number(lines!.replace(",", "")),
    0,
  );
  assert.ok(Math.abs(sum - Number(stated[1]!.replace(",", ""))) < 100, `the rows add up to ${sum}, not ${stated[1]}`);
});
