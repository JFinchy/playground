/** Guards on how the repo is wired, for mistakes no single app's build reports. */
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";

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
