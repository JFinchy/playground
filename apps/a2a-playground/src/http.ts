import type { Server } from "node:http";
import type { Express, NextFunction, Request, Response } from "express";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);
const LOOPBACK_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** Nothing here has authentication, so only this machine may talk to it: against DNS rebinding and drive-by pages. */
export function loopbackOnly(req: Request, res: Response, next: NextFunction): void {
  const { origin, host } = req.headers;
  const foreignOrigin = origin !== undefined && !LOOPBACK_ORIGIN.test(origin);
  if (foreignOrigin || !LOOPBACK_HOSTS.has((host ?? "").replace(/:\d+$/, "").toLowerCase())) {
    res.status(403).json({ error: "Only loopback requests are allowed" });
    return;
  }
  next();
}

export interface Listening {
  url: string;
  close(): Promise<void>;
}

export async function listen(app: Express, port: number): Promise<Listening> {
  const server = await new Promise<Server>((resolve, reject) => {
    const starting: Server = app.listen(port, "127.0.0.1", (error?: Error) => (error ? reject(error) : resolve(starting)));
  });
  return {
    url: `http://127.0.0.1:${port}`,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
