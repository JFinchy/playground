import { prisma } from "@techstore/db";
import { createApiServer } from "./server.js";

const server = createApiServer();
const port = await server.listen(Number(process.env.PORT || 3004));
console.log(`Connect-RPC server listening at http://localhost:${port} (HTTP/1.1 and h2c)`);

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.once(signal, async () => {
    await server.close();
    await prisma.$disconnect();
    process.exit(0);
  });
}
