import { defineConfig, devices } from "@playwright/test";
import { baseUrl, selectedApps } from "./apps";

const repoRoot = new URL("..", import.meta.url).pathname;

// Only start apps the run actually needs — see selectedApps().
const selected = selectedApps();

export default defineConfig({
  testDir: "./tests",
  outputDir: "./test-results",
  snapshotPathTemplate: "{testDir}/__screenshots__/{arg}{ext}",
  fullyParallel: false,
  workers: 1,
  reporter: [["list"], ["html", { outputFolder: "playwright-report", open: "never" }]],

  expect: {
    toHaveScreenshot: {
      // Anti-aliasing and subpixel text rendering differ slightly run to run even
      // on one machine. Zero tolerance produces failures that mean nothing.
      maxDiffPixelRatio: 0.01,
      threshold: 0.2,
      animations: "disabled",
      caret: "hide",
      scale: "css",
    },
  },

  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 900 },
    deviceScaleFactor: 1,
    colorScheme: "light",
    timezoneId: "UTC",
    locale: "en-US",
    screenshot: "only-on-failure",
    trace: "retain-on-failure",
  },

  // reuseExistingServer keeps an already-running `pnpm dev` stack — without it,
  // every run pays web-leptos's compile.
  webServer: selected.map((app) => ({
    command: app.command,
    cwd: new URL(app.cwd, `file://${repoRoot}`).pathname,
    url: baseUrl(app),
    timeout: app.startupMs ?? 120_000,
    reuseExistingServer: true,
    stdout: "ignore" as const,
    stderr: "pipe" as const,
  })),
});
