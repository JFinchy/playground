/** Whole requests no SDK client would send, at every server and through the gateway. */
import { expect, inject, test } from "vitest";
import { PORTS, url } from "../src/config.js";
import { compare, type Finding } from "../src/findings.js";
import { isAlive } from "../src/processes.js";
import { attack, foreignOrigin } from "../src/raw.js";
import { UPSTREAMS } from "../src/stack.js";

const TARGETS = [
  ...UPSTREAMS.map(({ name, url: direct }) => ({ server: name, url: direct })),
  { server: "gateway", url: url(PORTS.gateway) },
  ...UPSTREAMS.map(({ name }) => ({ server: name, url: url(PORTS.gateway, `/servers/${name}/mcp`) })),
];

test("no server leaks, errs or oversizes beyond what is listed", async () => {
  const findings: Finding[] = [];
  for (const { server, url: target } of TARGETS) {
    for (const problem of await attack(target)) {
      findings.push({ server, target: "(protocol)", kind: problem.problem, case: problem.attack, detail: problem.detail });
    }
    const status = await foreignOrigin(target);
    if (status !== 403) {
      const detail = `HTTP ${status} from ${target}`;
      findings.push({ server, target: "(protocol)", kind: "origin-accepted", case: "foreign-origin", detail });
    }
    for (const { name, pid } of inject("processes")) expect(isAlive(pid), `${name} after attacking ${target}`).toBe(true);
  }
  expect(compare("protocol", findings)).toEqual({ unlisted: [], fixed: [] });
});
