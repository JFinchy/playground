/**
 * Stands in for api-rest, api-trpc and api-graphql, so mcp-techstore never reaches a
 * server the checks did not start (its default is port 3001).
 */
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { PRODUCTS } from "./catalogue.js";

const send = (res: ServerResponse, status: number, value: unknown) =>
  res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));

/** A throw from a request handler ends the process, and the checks run in this one. */
const orRefuse = (res: ServerResponse, handle: () => void) => {
  try {
    handle();
  } catch {
    send(res, 400, { error: "Bad request" });
  }
};

function answer(req: IncomingMessage, res: ServerResponse): void {
  // A target such as `//` is not a URL.
  const url = URL.parse(req.url ?? "/", "http://localhost");
  if (!url) return void res.writeHead(404).end();
  const { pathname, searchParams } = url;
  const json = (status: number, value: unknown): void => void send(res, status, value);
  const find = (id: unknown) => PRODUCTS.find((product) => product.id === id) ?? null;

  if (pathname === "/rest/health") return json(200, { status: "ok" });
  if (pathname === "/rest/products") return json(200, PRODUCTS);
  if (pathname.startsWith("/rest/products/")) {
    const product = find(decodeURIComponent(pathname.slice("/rest/products/".length)));
    return product ? json(200, product) : json(404, { error: "Product not found" });
  }
  if (pathname.startsWith("/trpc/")) {
    const input = JSON.parse(searchParams.get("input") ?? "{}");
    const procedure = pathname.slice("/trpc/".length);
    const data = procedure === "getProducts" ? PRODUCTS : procedure === "getProduct" ? find(input["0"]) : "ok";
    return json(200, [{ result: { data } }]);
  }
  if (pathname === "/graphql") {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => orRefuse(res, () => {
      const { query = "", variables = {} } = JSON.parse(body);
      const data = query.includes("query Products")
        ? { products: PRODUCTS }
        : query.includes("query Product(")
          ? { product: find(variables.id) }
          : { health: "ok" };
      json(200, { data });
    }));
    return;
  }
  json(404, { error: "Not found" });
}

export async function startBackend(port: number): Promise<{ stop(): Promise<void> }> {
  const server = createServer((req, res) => orRefuse(res, () => answer(req, res)));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", resolve);
  });
  return {
    async stop() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
