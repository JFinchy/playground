/** Every way in to every server under check. */
import { PORTS, url } from "./config.js";
import type { Era } from "./harness.js";
import { UPSTREAMS } from "./stack.js";

export interface Route {
  /** "direct", "passthrough" (/servers/<name>/mcp) or "aggregated" (/mcp). */
  via: "direct" | "passthrough" | "aggregated";
  server: string;
  era: Era;
  url: string;
}

/** `legacy` speaks 2025 only. */
const erasOf = (server: string): Era[] => (server === "legacy" ? ["2025"] : ["2025", "2026"]);

export const ROUTES: Route[] = [
  ...UPSTREAMS.flatMap((upstream) =>
    erasOf(upstream.name).map((era) => ({ via: "direct" as const, server: upstream.name, era, url: upstream.url })),
  ),
  ...UPSTREAMS.map(({ name }) => ({
    via: "passthrough" as const,
    server: name,
    era: "2025" as const,
    url: url(PORTS.gateway, `/servers/${name}/mcp`),
  })),
  { via: "aggregated", server: "*", era: "2026", url: url(PORTS.gateway) },
];

export const label = ({ via, server, era }: Route): string => `${via} ${server} ${era}`;
