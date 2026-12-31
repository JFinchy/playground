/**
 * Everything, on consecutive ports from `basePort`:
 *   +0 page  +1 mcp-gateway  +2 mcp-techstore  +3 fixture catalogue
 *   +4 shopper  +5 catalogue  +6 checkout
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startCatalogue } from "./agents/catalogue.js";
import { startCheckout } from "./agents/checkout.js";
import { startShopper } from "./agents/shopper.js";
import type { Brain } from "./brain.js";
import { startCatalogueApi } from "./fixtures.js";
import { startApp } from "./processes.js";
import { Tracer } from "./trace.js";
import { startUi } from "./ui.js";

/** The only tools the agents need, so the only ones the gateway lets through. */
export const TOOLS = ["search_products", "create_basket", "add_to_cart", "apply_promo", "clear_cart"];

export type AgentName = "shopper" | "catalogue" | "checkout";

export interface StackOptions {
  basePort?: number;
  brain?: Brain;
  /** A real api-rest for mcp-techstore to read instead of the fixtures. */
  restUrl?: string;
  /** An MCP endpoint to use instead of starting mcp-techstore behind mcp-gateway. */
  mcpUrl?: string;
  /** Agents to leave down, to see what the others do about it. */
  skip?: string[];
  timeoutMs?: number;
}

export interface Stack {
  urls: Partial<Record<AgentName | "ui" | "gateway" | "techstore", string>>;
  /** Where the user's messages go, whether or not anybody was started there. */
  shopperUrl: string;
  /** Base URLs that answer GET /traces. */
  traceSources: string[];
  userTracer: Tracer;
  stop(): Promise<void>;
}

/**
 * `startStack`, stopped by a signal. The handlers go on first: a signal that arrives while
 * the stack is still starting would otherwise leave the servers already spawned running.
 */
export async function startSignalledStack(
  options: StackOptions,
  signals: NodeJS.Signals[],
  exitCode: (signal: NodeJS.Signals) => number,
): Promise<Stack> {
  let stack: Stack | undefined;
  let stopping: Promise<void> | undefined;
  for (const signal of signals) {
    // `on`, not `once`: the `tsx` command listens too, and exits for us if it finds nobody else.
    process.on(signal, () => {
      // Nothing to await yet: exiting runs the kill hook of every server spawned so far.
      if (!stack) process.exit(exitCode(signal));
      // A repeat waits for the same stop. `tsx watch` sends a second one after Ctrl+C.
      void (stopping ??= stack.stop()).then(() => process.exit(exitCode(signal)));
    });
  }
  return (stack = await startStack(options));
}

export async function startStack(options: StackOptions = {}): Promise<Stack> {
  const { basePort = 3850, brain, skip = [], timeoutMs } = options;
  const url = (offset: number) => `http://127.0.0.1:${basePort + offset}`;
  const stops: (() => Promise<unknown>)[] = [];
  const stop = async () => {
    for (const next of stops.splice(0).reverse()) await next();
  };

  try {
    const urls: Stack["urls"] = { ui: url(0) };
    let mcpUrl = options.mcpUrl;
    let mcpName = "mcp";
    if (!mcpUrl) {
      let restUrl = options.restUrl;
      if (!restUrl) {
        const api = await startCatalogueApi(basePort + 3);
        stops.push(api.close);
        restUrl = api.url;
      }
      // Every backend is pointed here, so nothing can reach a server on the default ports.
      stops.push(await startApp("mcp-techstore", basePort + 2, { REST_URL: restUrl, TRPC_URL: restUrl, GRAPHQL_URL: restUrl, GRPC_URL: restUrl }));
      urls.techstore = url(2);

      const directory = await mkdtemp(join(tmpdir(), "a2a-playground-"));
      stops.push(() => rm(directory, { recursive: true, force: true }));
      const config = join(directory, "gateway.config.json");
      await writeFile(config, JSON.stringify({ upstreams: [{ name: "techstore", url: `${url(2)}/mcp`, allowTools: TOOLS }] }));
      stops.push(await startApp("mcp-gateway", basePort + 1, { GATEWAY_CONFIG: config, HOST: "127.0.0.1" }));
      urls.gateway = url(1);
      mcpUrl = `${url(1)}/servers/techstore/mcp`;
      mcpName = "mcp-gateway";
    }

    const start = async (name: AgentName, begin: () => Promise<{ url: string; close(): Promise<void> }>) => {
      if (skip.includes(name)) return;
      const agent = await begin();
      stops.push(agent.close);
      urls[name] = agent.url;
    };
    await start("catalogue", () => startCatalogue({ port: basePort + 5, mcpUrl, mcpName, brain }));
    await start("checkout", () => startCheckout({ port: basePort + 6, mcpUrl, mcpName, brain }));
    await start("shopper", () => startShopper({ port: basePort + 4, peers: [url(5), url(6)], brain, timeoutMs }));

    const userTracer = new Tracer();
    const traceSources = [`${url(0)}/user`, ...[urls.shopper, urls.catalogue, urls.checkout, urls.gateway].filter((s) => s !== undefined)];
    const ui = await startUi(basePort, userTracer, traceSources);
    stops.push(ui.close);
    return { urls, shopperUrl: url(4), traceSources, userTracer, stop };
  } catch (error) {
    await stop();
    throw error;
  }
}
