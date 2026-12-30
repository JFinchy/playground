import { loadConfig } from "./config.js";
import { startGateway } from "./server.js";

const port = Number(process.env.PORT ?? 3500);
// Loopback only unless asked: there is no authentication.
const host = process.env.HOST ?? "127.0.0.1";
const file = process.env.GATEWAY_CONFIG ?? new URL("../gateway.config.json", import.meta.url);

const config = loadConfig(file);
const gateway = await startGateway(config, { port, host }).catch((error: Error) => {
  console.error(`Cannot listen on ${host}:${port}: ${error.message}`);
  process.exit(1);
});

console.log(`mcp-gateway  ${gateway.url}/mcp  (all upstreams, namespaced)`);
for (const { name, url } of config.upstreams) console.log(`  ${gateway.url}/servers/${name}/mcp  -> ${url}`);
console.log(`  traces  ${gateway.url}/traces\n  metrics ${gateway.url}/metrics`);
if (config.otlpTracesUrl) console.log(`  exporting spans to ${config.otlpTracesUrl}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, () => void gateway.close().then(() => process.exit(0)));
}
