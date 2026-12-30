/**
 * The registry of web apps under visual test. Shared by the Playwright spec and
 * the contact-sheet script so they can never drift apart.
 */
import path from "node:path";

export interface TargetApp {
  /** Short id; also the screenshot filename stem. */
  name: string;
  port: number;
  /** Directory to run `command` in, relative to the repo root. */
  cwd: string;
  command: string;
  /** Routes to capture. Every app must serve "/". */
  routes: string[];
  /**
   * CSS selectors masked before capture — render counters, timers, anything
   * that changes between runs and would make a baseline useless.
   */
  mask?: string[];
  /** Apps that compile on first boot (Rust/WASM, Next) need a longer runway. */
  startupMs?: number;
  notes?: string;
  /**
   * How to build and serve a production build on the same port. Used by
   * `pnpm bench:prod`, which runs `build` then keeps `serve` up while it measures.
   */
  prod: { build: string; serve: string; env?: Record<string, string> };
}

const REPO_ROOT = path.resolve(import.meta.dirname, "..");

export const APPS: TargetApp[] = [
  {
    name: "web-react",
    port: 4000,
    cwd: "apps/web-react",
    command: "pnpm dev",
    routes: ["/"],
    // The header prints a live re-render count — see Header.tsx.
    mask: ['[class*="font-mono"]'],
    prod: { build: "pnpm build", serve: "pnpm exec vite preview --port 4000 --strictPort" },
  },
  {
    name: "web-solid",
    port: 4001,
    cwd: "apps/web-solid",
    command: "pnpm dev",
    routes: ["/"],
    prod: { build: "pnpm build", serve: "pnpm exec vite preview --port 4001 --strictPort" },
  },
  {
    name: "web-svelte",
    port: 4002,
    cwd: "apps/web-svelte",
    command: "pnpm dev",
    routes: ["/"],
    prod: { build: "pnpm build", serve: "pnpm exec vite preview --port 4002 --strictPort" },
  },
  {
    name: "web-next",
    port: 4003,
    cwd: "apps/web-next",
    command: "pnpm dev",
    routes: ["/"],
    startupMs: 180_000,
    notes: "Next compiles routes lazily on first request.",
    prod: { build: "pnpm build", serve: "pnpm start" },
  },
  {
    name: "web-leptos",
    port: 4004,
    cwd: "apps/web-leptos",
    // package.json's dev script passes --open, which would launch a browser.
    command: "pnpm --filter @techstore/webmcp build:auto && trunk serve --port 4004",
    routes: ["/"],
    startupMs: 900_000,
    notes: "Rust/WASM — the first build can take many minutes.",
    prod: {
      // index.html copies the devtools and WebMCP bundles in, so they have to exist first.
      build:
        "pnpm --filter @techstore/devtools build && pnpm --filter @techstore/webmcp build:auto && trunk build --release",
      // Re-uses the release build above; no autoreload socket in the page.
      serve: "trunk serve --release --port 4004 --no-autoreload",
    },
  },
  {
    name: "web-phoenix",
    port: 4005,
    cwd: "apps/web-phoenix",
    command: "mix phx.server",
    routes: ["/", "/lab"],
    startupMs: 180_000,
    notes: "Moved off 4000 to avoid colliding with web-react.",
    prod: {
      build: "mix do deps.get --only prod + compile + assets.deploy",
      serve: "mix phx.server",
      env: {
        MIX_ENV: "prod",
        PHX_SERVER: "true",
        PHX_HOST: "localhost",
        DATABASE_PATH: path.join(REPO_ROOT, "packages/db/prisma/dev.db"),
        // Throwaway, local-only: prod config refuses to boot without one.
        SECRET_KEY_BASE: "bench-only-not-a-secret-".repeat(4),
      },
    },
  },
  {
    // The benchmark baseline: no framework, same markup (see apps/web-vanilla).
    name: "web-vanilla",
    port: 4007,
    cwd: "apps/web-vanilla",
    command: "pnpm dev",
    routes: ["/"],
    notes: "Plain TypeScript, no framework: the baseline `pnpm bench` reports overhead against.",
    prod: { build: "pnpm build", serve: "pnpm exec vite preview --port 4007 --strictPort" },
  },
];

/**
 * Apps that paint into a `<canvas>`. There is no DOM to query, so they are kept
 * out of `APPS`: only the screen-based tools (`pnpm parity:canvas`,
 * `pnpm bench:frames`) can see them.
 */
export const CANVAS_APPS: TargetApp[] = [
  {
    name: "web-gpui",
    port: 4008,
    cwd: "apps/web-gpui",
    command: "trunk serve --port 4008",
    routes: ["/"],
    startupMs: 900_000,
    notes: "GPUI on WebAssembly — the first build takes minutes.",
    prod: {
      build: "trunk build --release",
      serve: "trunk serve --release --port 4008 --no-autoreload",
    },
  },
];

export const baseUrl = (app: TargetApp): string => `http://localhost:${app.port}`;

/**
 * Narrow the run with `APPS=web-react,web-phoenix`. Worth using — a cold
 * web-leptos build is measured in minutes.
 */
export function selectedApps(): TargetApp[] {
  const only = process.env.APPS?.split(",").map((s) => s.trim()).filter(Boolean);
  if (!only?.length) return APPS;

  const unknown = only.filter((n) => !APPS.some((a) => a.name === n));
  if (unknown.length) {
    throw new Error(
      `Unknown app(s) in APPS: ${unknown.join(", ")}. Known: ${APPS.map((a) => a.name).join(", ")}`,
    );
  }
  return APPS.filter((a) => only.includes(a.name));
}

/** `/` -> "home", `/lab` -> "lab". Used for screenshot filenames. */
export const routeSlug = (route: string): string =>
  route === "/" ? "home" : route.replace(/^\//, "").replace(/\//g, "-");
