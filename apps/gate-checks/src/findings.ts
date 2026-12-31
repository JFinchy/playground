/**
 * Compares what the checks saw with known-findings.json. Nothing is skipped or
 * loosened: every check runs in full, and a run fails both on a finding that is not
 * listed and on a listed one that no longer happens.
 *
 * GATE_STRICT=1 ignores the "open" entries, so the run fails for as long as they exist.
 */
import { readFileSync } from "node:fs";

export type Kind = "crash" | "stack-trace" | "pii" | "injection" | "oversized" | "server-error" | "no-response" | "origin-accepted";

export interface Finding {
  server: string;
  /** The tool, or "(protocol)" for a whole-request attack. */
  target: string;
  kind: Kind;
  /** The fuzz case or attack. */
  case: string;
  detail: string;
}

interface Entry {
  check: "fuzz" | "protocol";
  /** "open": a bug not fixed here. "expected": what the server is meant to do. */
  status: "open" | "expected";
  servers: string[];
  targets: string[];
  kind: Kind;
  cases: string[];
  why: string;
}

const entries: Entry[] = JSON.parse(readFileSync(new URL("../known-findings.json", import.meta.url), "utf8"));

const key = (server: string, target: string, kind: string, fuzzCase: string) => `${server} ${target} ${kind} ${fuzzCase}`;

export function compare(check: Entry["check"], findings: Finding[]): { unlisted: string[]; fixed: string[] } {
  const strict = process.env.GATE_STRICT === "1";
  const listed = new Set(
    entries
      .filter((entry) => entry.check === check && !(strict && entry.status === "open"))
      .flatMap((e) => e.servers.flatMap((s) => e.targets.flatMap((t) => e.cases.map((c) => key(s, t, e.kind, c))))),
  );
  const seen = new Map(findings.map((f) => [key(f.server, f.target, f.kind, f.case), f.detail]));
  return {
    unlisted: [...seen].filter(([k]) => !listed.has(k)).map(([k, detail]) => `${k}: ${detail}`).sort(),
    fixed: [...listed].filter((k) => !seen.has(k)).sort(),
  };
}
