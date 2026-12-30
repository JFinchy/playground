import { prisma } from "@techstore/db";
import { createApiServer } from "./server.js";

const server = createApiServer();
// Loopback only unless asked: there is no authentication.
const host = process.env.HOST || "127.0.0.1";
const wanted = Number(process.env.PORT || 3004);
const port = await server.listen(wanted, host).catch((error: Error) => {
  console.error(`Cannot listen on ${host}:${wanted}: ${error.message}`);
  process.exit(1);
});
console.log(`Connect-RPC server listening at http://localhost:${port} (HTTP/1.1 and h2c)`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await server.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}
