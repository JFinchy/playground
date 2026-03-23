import { createHTTPServer } from "@trpc/server/adapters/standalone";
import cors from "cors";
import { appRouter } from "./router";
import { createContext } from "./context";

const server = createHTTPServer({
  router: appRouter,
  createContext,
  middleware: cors(),
});

const port = 3002;

server.listen(port);
console.log(`tRPC Server listening at http://localhost:${port}`);
