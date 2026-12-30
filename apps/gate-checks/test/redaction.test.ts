/** The gateway's redaction, judged by gate's own matcher. The dummy `echo` supplies the PII. */
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import "@gate/mcp/vitest";
import { afterAll, beforeAll, expect, test } from "vitest";
import { appDir, PORTS, url } from "../src/config.js";
import { openHarness, type Era } from "../src/harness.js";
import { startProcess, type Started } from "../src/processes.js";

const TEXT = "jane.doe@example.com, 123-45-6789, 4111 1111 1111 1111, (415) 555-0132";

let redacting: Started;
beforeAll(async () => {
  const dir = mkdtempSync(join(tmpdir(), "gate-checks-redact-"));
  const config = join(dir, "gateway.config.json");
  writeFileSync(config, JSON.stringify({ upstreams: [{ name: "core", url: url(PORTS.dummies) }], redactPii: true }));
  redacting = await startProcess({
    name: "redacting-gateway",
    cwd: appDir("mcp-gateway"),
    entry: "src/index.ts",
    ports: [PORTS.redactingGateway],
    env: { PORT: String(PORTS.redactingGateway), HOST: "127.0.0.1", GATEWAY_CONFIG: config },
    ready: /metrics/,
    logFile: join(dir, "gateway.log"),
  });
});
afterAll(async () => {
  await redacting?.stop();
});

const ROUTES: [string, string, Era][] = [
  ["/mcp", "core__echo", "2026"],
  ["/servers/core/mcp", "echo", "2025"],
  ["/servers/core/mcp", "echo", "2026"],
];

async function echo(port: number, path: string, tool: string, era: Era) {
  const harness = await openHarness(url(port, path), era);
  try {
    return await harness.callTool(tool, { text: TEXT });
  } finally {
    await harness.close();
  }
}

test.each(ROUTES)("%s %s %s: redacted when redactPii is on", async (path, tool, era) => {
  const result = await echo(PORTS.redactingGateway, path, tool, era);
  expect(result.isError).toBe(false);
  expect(result).toHaveNoPII();
});

test.each(ROUTES)("%s %s %s: untouched by default", async (path, tool, era) => {
  const result = await echo(PORTS.gateway, path, tool, era);
  expect(result).not.toHaveNoPII();
  expect(result.content[0]!.text).toBe(TEXT);
});
