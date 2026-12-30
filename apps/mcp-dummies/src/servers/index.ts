import { DEFAULT_PORTS, SERVER_NAMES, type ServerName } from "../conformance/index.js";
import { listen, type Endpoint, type Listening } from "../http.js";
import { appsEndpoint } from "./apps.js";
import { coreEndpoint } from "./core.js";
import { interactiveEndpoint } from "./interactive.js";
import { legacyEndpoint } from "./legacy.js";
import { tasksEndpoint } from "./tasks.js";

const ENDPOINTS: Record<ServerName, () => Endpoint> = {
  core: coreEndpoint,
  interactive: interactiveEndpoint,
  tasks: tasksEndpoint,
  apps: appsEndpoint,
  legacy: legacyEndpoint,
};

/** Starts every dummy; each takes its default port shifted by `basePort - 3300`. */
export async function startAll(basePort = DEFAULT_PORTS.core): Promise<Record<ServerName, Listening>> {
  const started = {} as Record<ServerName, Listening>;
  for (const name of SERVER_NAMES) {
    const port = basePort + DEFAULT_PORTS[name] - DEFAULT_PORTS.core;
    started[name] = await listen(ENDPOINTS[name](), port);
  }
  return started;
}
