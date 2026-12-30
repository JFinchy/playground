import { SERVER_NAMES } from "./conformance/index.js";
import { startAll } from "./servers/index.js";

const basePort = Number(process.env.DUMMY_BASE_PORT ?? 3300);
const servers = await startAll(basePort);
for (const name of SERVER_NAMES) console.log(`${name.padEnd(12)} ${servers[name].url}`);
