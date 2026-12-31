import type { Server } from "node:http";
import type { Express } from "express";

/** Binds the first free port in the range set aside for this app's test runs. */
export async function listenInRange(app: Express): Promise<{ server: Server; port: number }> {
  for (let port = 3400; port <= 3449; port++) {
    const server = await new Promise<Server | null>((resolve, reject) => {
      const s = app.listen(port, "127.0.0.1", (error?: NodeJS.ErrnoException) => {
        if (!error) resolve(s);
        else if (error.code === "EADDRINUSE") resolve(null);
        else reject(error);
      });
    });
    if (server) return { server, port };
  }
  throw new Error("No free port in 3400-3449");
}
