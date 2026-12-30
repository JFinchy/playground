/**
 * The four backends as the server sees them, each stood in for by a small server here:
 * REST, tRPC and GraphQL on one HTTP port, gRPC on an HTTP/2 port of its own.
 */
import assert from "node:assert/strict";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttp2Server, type ServerHttp2Session } from "node:http2";
import type { Server as NetServer } from "node:net";
import { after, before, test } from "node:test";
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { connectNodeAdapter } from "@connectrpc/connect-node";
import { TechStoreService } from "api-grpc/client";
import { connect, PORT_BASE, send, startServer, type Server } from "./helpers.js";

const BASE = `http://127.0.0.1:${PORT_BASE + 4}`;
const URL_ = `${BASE}/mcp`;
const HTTP_PORT = PORT_BASE + 5;
const GRPC_PORT = PORT_BASE + 6;

const DATE = new Date("2026-01-02T03:04:05.678Z");
// The last one is all proto3 default values, which a careless conversion drops.
const PRODUCTS = [1, 2, 3, 4, 0].map((n) => ({
  id: `3f9c2a7e-5b1d-4c8a-a6f0-9d2e7b4c1a1${n}`,
  name: `Gadget ${n}`,
  description: n ? `Gadget number ${n}` : "",
  price: n * 10,
  image: `https://picsum.photos/seed/${n}/200`,
  stock: n,
  createdAt: DATE.toISOString(),
  updatedAt: DATE.toISOString(),
}));
const FREE = PRODUCTS[4]!;

const toMessage = (product: (typeof PRODUCTS)[number]) => ({
  ...product,
  createdAt: timestampFromDate(DATE),
  updatedAt: timestampFromDate(DATE),
});

/** What the gRPC stand-in serves and saw; tests change it. */
const grpc = { products: PRODUCTS, pageSize: 2, endless: false, bodyBytes: 0, contentTypes: new Set<string>() };

const httpBackends = createHttpServer((req, res) => {
  const { pathname, searchParams } = new URL(req.url!, "http://localhost");
  const json = (status: number, value: unknown) =>
    res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify(value));
  const find = (id: unknown) => PRODUCTS.find((product) => product.id === id) ?? null;
  if (pathname === "/health") return json(200, { status: "ok" });
  if (pathname === "/products") return json(200, PRODUCTS);
  if (pathname.startsWith("/products/")) {
    const product = find(pathname.slice("/products/".length));
    return product ? json(200, product) : json(404, { error: "Product not found" });
  }
  if (pathname.startsWith("/trpc/")) {
    const input = JSON.parse(searchParams.get("input") ?? "{}");
    const procedure = pathname.slice("/trpc/".length);
    const data = procedure === "getProducts" ? PRODUCTS : procedure === "getProduct" ? find(input["0"]) : "ok";
    return json(200, [{ result: { data } }]);
  }
  let body = "";
  req.on("data", (chunk) => (body += chunk));
  req.on("end", () => {
    const { query = "", variables = {} } = JSON.parse(body);
    const data = query.includes("query Products")
      ? { products: PRODUCTS }
      : query.includes("query Product(")
        ? { product: find(variables.id) }
        : { health: "ok" };
    json(200, { data });
  });
});

const handler = connectNodeAdapter({
  routes: (router) =>
    router.service(TechStoreService, {
      listProducts({ pageToken }) {
        const from = Number(pageToken || 0);
        const to = from + grpc.pageSize;
        return {
          products: grpc.products.slice(from, to).map(toMessage),
          nextPageToken: grpc.endless ? "0" : to < grpc.products.length ? String(to) : "",
        };
      },
      getProduct({ id }) {
        const product = grpc.products.find((p) => p.id === id);
        if (!product) throw new ConnectError("product not found", Code.NotFound);
        return toMessage(product);
      },
    }),
});

const sessions = new Set<ServerHttp2Session>();
/** Counts the response body bytes as they go onto the wire, compressed or not. */
const grpcBackend = createHttp2Server((req, res) => {
  grpc.contentTypes.add(String(req.headers["content-type"]));
  const write = res.write.bind(res) as (...args: unknown[]) => boolean;
  res.write = ((chunk: Uint8Array, ...rest: unknown[]) => {
    grpc.bodyBytes += chunk.byteLength;
    return write(chunk, ...rest);
  }) as typeof res.write;
  handler(req, res);
});
grpcBackend.on("session", (session) => {
  sessions.add(session);
  session.once("close", () => sessions.delete(session));
});

const listen = (server: NetServer, port: number) =>
  new Promise<void>((resolve, reject) => server.once("error", reject).listen(port, "127.0.0.1", resolve));

let server: Server;

before(async () => {
  await listen(httpBackends, HTTP_PORT);
  await listen(grpcBackend, GRPC_PORT);
  const url = `http://127.0.0.1:${HTTP_PORT}`;
  server = await startServer({
    PORT: String(PORT_BASE + 4),
    REST_URL: url,
    TRPC_URL: `${url}/trpc`,
    GRAPHQL_URL: `${url}/graphql`,
    GRPC_URL: `http://127.0.0.1:${GRPC_PORT}`,
  });
});

after(async () => {
  await server?.stop();
  httpBackends.closeAllConnections();
  httpBackends.close();
  for (const session of sessions) session.destroy();
  grpcBackend.close();
});

type Data = Record<string, any>;

async function call(name: string, args: Data = {}, era: "legacy" | "modern" = "modern") {
  const client = await connect(URL_, era);
  try {
    const result = await client.callTool({ name, arguments: args });
    return {
      isError: result.isError === true,
      data: result.structuredContent as Data,
      text: (result.content as { text: string }[]).map((c) => c.text).join("\n"),
    };
  } finally {
    await client.close();
  }
}

test("list_backends and /healthz report gRPC as the fourth backend", async () => {
  const { data } = await call("list_backends");
  assert.deepEqual(data.backends.map((b: Data) => [b.backend, b.healthy]), [
    ["rest", true],
    ["trpc", true],
    ["graphql", true],
    ["grpc", true],
  ]);
  assert.equal(data.backends[3].endpoint, `http://127.0.0.1:${GRPC_PORT}`);
  const health = JSON.parse((await send(`${BASE}/healthz`, { method: "GET" })).text);
  assert.deepEqual(health.backends.at(-1), { backend: "grpc", healthy: true });
});

test("compare_backends covers gRPC: every page, the bytes on the wire, and agreement", async () => {
  grpc.bodyBytes = 0;
  grpc.contentTypes.clear();
  const { data, text } = await call("compare_backends");
  assert.equal(data.agree, true, text);
  assert.deepEqual(data.results.map((r: Data) => r.backend), ["rest", "trpc", "graphql", "grpc"]);
  const row = data.results[3];
  assert.equal(row.ok, true, row.error);
  assert.equal(row.productCount, PRODUCTS.length, "did not follow next_page_token");
  assert.equal(row.bytes, grpc.bodyBytes);
  assert.ok(row.bytes < data.results[0].bytes, "protobuf should be smaller than the same rows as JSON");
  assert.ok(row.ms >= 0);
  assert.match([...grpc.contentTypes].join(), /^application\/grpc/, "not the gRPC protocol");
});

// Large enough that the server would compress it, if the client let it.
test("the gRPC response is not compressed, so its size compares with the others'", async () => {
  grpc.products = PRODUCTS.map((p) => ({ ...p, description: "compressible ".repeat(200) }));
  grpc.bodyBytes = 0;
  try {
    const { data } = await call("compare_backends");
    assert.ok(grpc.bodyBytes > 10_000, `${grpc.bodyBytes} bytes on the wire: compressed`);
    assert.equal(data.results[3].bytes, grpc.bodyBytes);
  } finally {
    grpc.products = PRODUCTS;
  }
});

test("compare_backends says when gRPC disagrees", async () => {
  grpc.products = PRODUCTS.slice(1);
  try {
    const { data, text } = await call("compare_backends");
    assert.equal(data.agree, false);
    assert.match(text, /disagree/);
  } finally {
    grpc.products = PRODUCTS;
  }
});

test("a gRPC server that never stops paging is an error, not a hang", async () => {
  grpc.endless = true;
  try {
    const { data } = await call("compare_backends");
    assert.equal(data.results[3].ok, false);
    assert.match(data.results[3].error, /page/);
  } finally {
    grpc.endless = false;
  }
});

for (const era of ["legacy", "modern"] as const) {
  test(`a ${era} client searches, reads and shops over gRPC`, async () => {
    const found = await call("search_products", { backend: "grpc", limit: 50 }, era);
    assert.equal(found.isError, false, found.text);
    assert.equal(found.data.stats.backend, "grpc");
    // The same shape as REST's, zero values and timestamps included.
    const byId = (a: Data, b: Data) => a.id.localeCompare(b.id);
    assert.deepEqual([...found.data.products].sort(byId), [...PRODUCTS].sort(byId));

    const one = await call("get_product", { product_id: FREE.id, backend: "grpc" }, era);
    assert.deepEqual(one.data.product, FREE);

    const basket_id = (await call("create_basket", {}, era)).data.id;
    const added = await call("add_to_cart", { basket_id, product_id: FREE.id, backend: "grpc" }, era);
    assert.equal(added.isError, false, added.text);
    // What the cart panel renders from.
    const shown = await call("show_cart", { basket_id }, era);
    assert.deepEqual(shown.data.items, [{ product: FREE, quantity: 1 }]);
    assert.equal(shown.data.total, 0);
  });
}

test("an unknown product over gRPC is a tool error that says so", async () => {
  const reply = await call("get_product", { product_id: "3f9c2a7e-5b1d-4c8a-a6f0-9d2e7b4c1aff", backend: "grpc" });
  assert.equal(reply.isError, true);
  assert.match(reply.text, /No product with id/);
});

test("the tools offer grpc and say there are four backends", async () => {
  const client = await connect(URL_);
  const { tools } = await client.listTools();
  await client.close();
  for (const name of ["search_products", "get_product", "add_to_cart"]) {
    const properties = tools.find((t) => t.name === name)!.inputSchema.properties as Data;
    assert.deepEqual(properties.backend.enum, ["rest", "trpc", "graphql", "grpc"], name);
  }
  for (const name of ["list_backends", "compare_backends"]) {
    const { description = "" } = tools.find((t) => t.name === name)!;
    assert.match(description, /four/, name);
  }
  assert.match(tools.find((t) => t.name === "compare_backends")!.description!, /gRPC/);
});

test("the trace shows which backend was asked for", async () => {
  await send(`${BASE}/trace`, { method: "DELETE" });
  await call("search_products", { backend: "grpc" });
  const { frames } = JSON.parse((await send(`${BASE}/trace`, { method: "GET" })).text);
  const sent = frames.find((f: Data) => f.direction === "in" && f.method === "tools/call");
  assert.equal(sent.payload.params.arguments.backend, "grpc");
});

test("the gRPC contract is a resource beside the other four", async () => {
  const client = await connect(URL_);
  const { resources } = await client.listResources();
  assert.ok(resources.some((r) => r.uri === "techstore://schema/proto"), "not listed");
  const { contents } = await client.readResource({ uri: "techstore://schema/proto" });
  await client.close();
  assert.match(String((contents[0] as { text?: string }).text), /service TechStoreService/);
});

// Last: these two take the gRPC backend away.
test("a gRPC server that does not answer times out", async () => {
  const listProducts = grpcBackend.listeners("request") as ((...args: unknown[]) => void)[];
  grpcBackend.removeAllListeners("request");
  grpcBackend.on("request", () => {});
  try {
    const { data } = await call("compare_backends");
    assert.equal(data.results[3].ok, false);
    assert.match(data.results[3].error, /gRPC backend.*deadline/i);
  } finally {
    grpcBackend.removeAllListeners("request");
    for (const listener of listProducts) grpcBackend.on("request", listener);
  }
});

test("a gRPC server that is down is reported, and the other three still compare", async () => {
  for (const session of sessions) session.destroy();
  await new Promise((resolve) => grpcBackend.close(resolve));
  const list = await call("list_backends");
  assert.equal(list.data.backends[3].healthy, false);
  assert.equal(list.data.backends.filter((b: Data) => b.healthy).length, 3);
  const { data, text } = await call("compare_backends");
  assert.equal(data.agree, true);
  assert.match(data.results[3].error, /gRPC backend at .* is unreachable/, text);
  const reply = await call("search_products", { backend: "grpc" });
  assert.equal(reply.isError, true);
  assert.match(reply.text, /unreachable/);
});
