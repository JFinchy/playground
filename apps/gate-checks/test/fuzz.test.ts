/** gate's fuzzer over every tool, by every route. */
import { expect, inject, test } from "vitest";
import { audit } from "../src/audit.js";
import { compare } from "../src/findings.js";
import { openHarness } from "../src/harness.js";
import { isAlive } from "../src/processes.js";
import { label, ROUTES } from "../src/routes.js";

test("no tool crashes, leaks or oversizes beyond what is listed", async () => {
  // Every tool list is read before any fuzzing: core's toggle_extras changes it.
  const opened = await Promise.all(ROUTES.map(async (route) => ({ route, harness: await openHarness(route.url, route.era) })));
  const results = await Promise.all(
    opened.map(async ({ route, harness }) => {
      try {
        return { route, ...(await audit(harness, route)) };
      } finally {
        await harness.close();
      }
    }),
  );

  for (const { route, tools, cases } of results) {
    expect(tools, label(route)).toBeGreaterThan(0);
    expect(cases, label(route)).toBe(tools * 10);
  }
  for (const { name, pid } of inject("processes")) expect(isAlive(pid), `${name} is still running`).toBe(true);
  expect(compare("fuzz", results.flatMap((result) => result.findings))).toEqual({ unlisted: [], fixed: [] });
});
