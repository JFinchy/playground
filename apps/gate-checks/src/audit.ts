/** Runs gate's fuzzer over every tool a route offers, and flattens what it finds. */
import { estimateTokens, fuzzTool, type McpHarness } from "@gate/mcp";
import { BUDGET_TOKENS } from "./config.js";
import type { Finding, Kind } from "./findings.js";
import type { Route } from "./routes.js";

/**
 * Long, but under express's 100 KB default. gate's one long case is 100 KB, which a
 * server with that limit refuses before its tool ever sees it.
 */
const LONG = "a".repeat(50_000);

/** `server` and `tool` for a tool name as this route lists it. */
const owner = (route: Route, name: string): [string, string] =>
  route.via === "aggregated" ? (name.split("__", 2) as [string, string]) : [route.server, name];

/** One call per string argument, each with a long value in it: is it sent back? */
async function reflections(harness: McpHarness, route: Route): Promise<Finding[]> {
  const findings: Finding[] = [];
  for (const { name, inputSchema } of await harness.listTools()) {
    const [server, target] = owner(route, name);
    const properties = (inputSchema.properties ?? {}) as Record<string, { type?: string; enum?: unknown }>;
    const required = (inputSchema.required ?? []) as string[];
    const strings = Object.keys(properties).filter((k) => properties[k]!.type === "string" && !properties[k]!.enum);
    for (const property of strings) {
      const args = Object.fromEntries(required.map((key) => [key, "sample_value"]));
      let response: unknown;
      try {
        response = await harness.callTool(name, { ...args, [property]: LONG });
      } catch (error) {
        response = (error as Error).message;
      }
      const tokens = estimateTokens(response);
      if (tokens > BUDGET_TOKENS) {
        findings.push({ server, target, kind: "oversized", case: `long_${property}`, detail: `${tokens} tokens` });
      }
    }
  }
  return findings;
}

export async function audit(harness: McpHarness, route: Route): Promise<{ tools: number; cases: number; findings: Finding[] }> {
  const findings: Finding[] = [];
  let cases = 0;
  const tools = await harness.listTools();
  for (const { name } of tools) {
    const [server, target] = owner(route, name);
    const report = await fuzzTool(harness, name, { budgetTokens: BUDGET_TOKENS });
    cases += report.casesRun;
    const add = (kind: Kind, fuzzCase: string, detail: string) =>
      findings.push({ server, target, kind, case: fuzzCase, detail: detail.slice(0, 200) });
    for (const issue of report.crashes) add("crash", issue.caseKind, issue.reason);
    for (const issue of report.stackTraceLeaks) add("stack-trace", issue.caseKind, issue.snippet ?? issue.reason);
    for (const { caseKind, findings: found } of report.piiFindings) {
      add("pii", caseKind, found.map((f) => `${f.entityType} at ${f.path}`).join(", "));
    }
    for (const { caseKind, findings: found } of report.injectionFindings) {
      add("injection", caseKind, found.map((f) => `${f.ruleId}: ${f.match}`).join(", "));
    }
    for (const { caseKind, actualTokens } of report.budgetViolations) add("oversized", caseKind, `${actualTokens} tokens`);
  }
  findings.push(...(await reflections(harness, route)));
  return { tools: tools.length, cases, findings };
}
