import type { Server } from "node:http";
import type { Express } from "express";
import { assertPortFree } from "./port.js";

/** Rejects when the port is taken, including the ways the bind itself does not notice. */
export async function listen(app: Express, host: string, port: number): Promise<Server> {
  await assertPortFree(host, port);
  return new Promise((resolve, reject) => {
    // Express passes a failed bind here; ignored, it reads as a successful start.
    const server = app.listen(port, host, (error?: Error) => (error ? reject(error) : resolve(server)));
  });
}
