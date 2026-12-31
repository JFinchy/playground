/**
 * Stands in for mcp-gateway behind the dev server's /gateway-api/ proxy, so the dashboard
 * can be checked without one running. The data comes from the gateway's own Tracer.
 */
import type { Page } from "@playwright/test";
import { Tracer } from "../apps/mcp-gateway/src/trace";

function hops() {
  const tracer = new Tracer();
  for (const [upstream, tool, isError] of [
    ["core", "echo", false],
    ["core", "fail", true],
    ["techstore", "search_products", false],
  ] as const) {
    const span = tracer.start({
      upstream: { name: upstream, url: "http://127.0.0.1:3300/mcp" },
      route: "aggregated",
      httpMethod: "POST",
      message: { id: 1, method: "tools/call", params: { name: tool } },
    });
    span.requestBytes = 120;
    span.responseBytes = 2048;
    span.observe({ id: 1, result: { isError } });
    span.finish();
  }
  return { metrics: tracer.metrics(), traces: { spans: tracer.traces() } };
}

/** `up()` is asked on every request, so a test can stop the "gateway" half way. */
export async function stubGateway(page: Page, up: () => boolean = () => true): Promise<void> {
  const { metrics, traces } = hops();
  await page.route("**/gateway-api/**", (route) => {
    // What Vite's proxy answers with nothing behind it.
    if (!up()) return route.fulfill({ status: 500, contentType: "text/plain", body: "" });
    return route.fulfill({ json: route.request().url().includes("/metrics") ? metrics : traces });
  });
}
