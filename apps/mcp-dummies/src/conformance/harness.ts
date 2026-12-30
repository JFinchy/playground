/**
 * The black-box side of the suite. Nothing here imports server code: a check
 * sees only what is on the wire at the URL it was given, so the same checks run
 * against a dummy directly or through a gateway.
 */
import assert from "node:assert/strict";
import {
  Client,
  StreamableHTTPClientTransport,
  type ClientOptions,
} from "@modelcontextprotocol/client";

export const MODERN = "2026-07-28";

export const SERVER_NAMES = ["core", "interactive", "tasks", "apps", "legacy"] as const;
export type ServerName = (typeof SERVER_NAMES)[number];

export interface Check {
  id: string;
  server: ServerName;
  /** The MCP capability that is missing if this fails. */
  capability: string;
  /** Why a proxy that is not a byte-level passthrough would fail it; omitted when it would not. */
  proxy?: string;
  run(t: CheckContext): Promise<void>;
}

export interface CheckContext {
  url: string;
  /** A connected client, closed when the check ends. Modern servers are pinned to 2026-07-28. */
  connect(options?: ClientOptions, setup?: (client: Client) => void): Promise<Client>;
  /** Registers cleanup that runs even when the check fails. */
  defer(fn: () => unknown): void;
}

export interface CheckResult {
  check: Check;
  error?: string;
}

const CHECK_TIMEOUT_MS = 10_000;

export async function runCheck(check: Check, url: string): Promise<CheckResult> {
  const cleanups: (() => unknown)[] = [];
  const context: CheckContext = {
    url,
    defer: (fn) => void cleanups.push(fn),
    async connect(options = {}, setup) {
      const mode = check.server === "legacy" ? ("legacy" as const) : { pin: MODERN };
      const client = new Client(
        { name: "mcp-conformance", version: "0.1.0" },
        // An empty logger: a missing capability is reported by the check, not the SDK's warnings.
        { versionNegotiation: { mode }, logger: {}, ...options },
      );
      setup?.(client);
      cleanups.push(() => client.close());
      await client.connect(new StreamableHTTPClientTransport(new URL(url)));
      return client;
    },
  };

  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      check.run(context),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`timed out after ${CHECK_TIMEOUT_MS}ms`)), CHECK_TIMEOUT_MS);
      }),
    ]);
    return { check };
  } catch (error) {
    return { check, error: error instanceof Error ? error.message : String(error) };
  } finally {
    clearTimeout(timer);
    for (const cleanup of cleanups.reverse()) {
      try {
        await cleanup();
      } catch {
        // A failed close must not mask the check's own result.
      }
    }
  }
}

type ToolResult = Awaited<ReturnType<Client["callTool"]>>;

export function textOf(result: ToolResult): string {
  return result.content.map((block) => (block.type === "text" ? block.text : "")).join("");
}

/** The text of a successful tool result; an `isError` result fails the check with its message. */
export function okText(result: ToolResult): string {
  assert.notEqual(result.isError, true, `tool returned isError: ${textOf(result)}`);
  return textOf(result);
}

export function okJson<T>(result: ToolResult): T {
  return JSON.parse(okText(result)) as T;
}

/** Asserts that a request fails with this JSON-RPC error code. */
export async function rejectsWithCode(request: Promise<unknown>, code: number): Promise<void> {
  await assert.rejects(request, (error: { code?: unknown; message?: string }) => {
    assert.equal(error.code, code, `expected error ${code}, got ${error.code}: ${error.message}`);
    return true;
  });
}

export const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Polls until `probe` returns a value, so checks never depend on a fixed delay. */
export async function eventually<T>(probe: () => T | undefined | Promise<T | undefined>, what: string): Promise<T> {
  const deadline = Date.now() + 3_000;
  for (;;) {
    const value = await probe();
    if (value !== undefined) return value;
    if (Date.now() > deadline) assert.fail(`never happened: ${what}`);
    await sleep(20);
  }
}
