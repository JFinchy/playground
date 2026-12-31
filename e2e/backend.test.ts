/** The API and MCP servers, started as real processes and spoken to over HTTP. */
import assert from "node:assert/strict";
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { createServer, type Server } from "node:http";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const ROOT = path.resolve(import.meta.dirname, "..");
const PRODUCT = { id: "11111111-2222-4333-8444-555555555555", name: "Gadget", price: 100, stock: 3 };

async function listening(server: Server) {
  server.listen(0);
  await once(server, "listening");
  return (server.address() as { port: number }).port;
}

async function freePort() {
  const probe = createServer();
  const port = await listening(probe);
  probe.close();
  return port;
}

/** Stands in for api-rest, down to answering `/products/` with the whole list. */
const fakeRest = createServer((req, res) => {
  const url = req.url!.replace(/\/$/, "");
  res.setHeader("content-type", "application/json");
  if (url === "/products") return res.end(JSON.stringify([PRODUCT]));
  if (url === `/products/${PRODUCT.id}`) return res.end(JSON.stringify(PRODUCT));
  res.writeHead(404).end("{}");
});

function start(app: string, args: string[], env: Record<string, string>) {
  const child = spawn(process.execPath, args, { cwd: path.join(ROOT, "apps", app), env: { ...process.env, ...env } });
  let output = "";
  child.stdout.on("data", (d) => (output += d));
  child.stderr.on("data", (d) => (output += d));
  return { child, output: () => output };
}

async function healthy(
  url: string,
  server: { child: ChildProcess; output: () => string },
  answered = (response: Response) => response.ok,
) {
  for (let i = 0; i < 100; i++) {
    if (server.child.exitCode !== null) break;
    if (await fetch(url).then(answered, () => false)) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.fail(`the server never answered ${url}:\n${server.output()}`);
}

test("the built REST API starts", async () => {
  await promisify(execFile)("pnpm", ["build"], { cwd: path.join(ROOT, "apps/api-rest") });
  const port = await freePort();
  const server = start("api-rest", ["dist/index.js"], { PORT: String(port) });
  try {
    await healthy(`http://localhost:${port}/health`, server);
  } finally {
    server.child.kill();
  }
});

for (const app of ["api-rest", "mcp-techstore"]) {
  test(`${app} exits with an error when its port is taken`, async () => {
    const holder = createServer((_, res) => res.end());
    const port = await listening(holder);
    const server = start(app, ["--import", "tsx", "src/index.ts"], { PORT: String(port) });
    const timeout = setTimeout(() => server.child.kill("SIGKILL"), 15_000);
    try {
      const [code] = await once(server.child, "exit");
      assert.equal(code, 1, server.output());
      assert.match(server.output(), /EADDRINUSE/);
    } finally {
      clearTimeout(timeout);
      holder.close();
    }
  });
}

type Result = { isError?: boolean; structuredContent?: any; content: { text: string }[] };

async function withMcp(
  run: (tool: (name: string, args?: object) => Promise<Result>) => Promise<void>,
  env: Record<string, string> = {},
) {
  const restPort = await listening(fakeRest);
  const port = await freePort();
  const server = start("mcp-techstore", ["--import", "tsx", "src/index.ts"], {
    PORT: String(port),
    REST_URL: `http://localhost:${restPort}`,
    ...env,
  });
  try {
    await healthy(`http://localhost:${port}/trace`, server);
    let id = 0;
    await run(async (name, args = {}) => {
      const res = await fetch(`http://localhost:${port}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
        body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method: "tools/call", params: { name, arguments: args } }),
      });
      // Streamable HTTP lets the server answer as JSON or as an event stream.
      const text = await res.text();
      const json = res.headers.get("content-type")?.startsWith("text/event-stream")
        ? text.split("\n").filter((line) => line.startsWith("data:")).at(-1)!.slice(5)
        : text;
      const body = JSON.parse(json) as { result?: Result; error?: { message: string } };
      // Arguments that fail the tool's schema may come back as a protocol error.
      return body.result ?? { isError: true, content: [{ text: body.error!.message }] };
    });
  } finally {
    server.child.kill();
    fakeRest.close();
  }
}

test("MCP clear_cart removes the promo code too", () =>
  withMcp(async (tool) => {
    const basket_id = (await tool("create_basket")).structuredContent.id;
    await tool("add_to_cart", { basket_id, product_id: PRODUCT.id });
    await tool("apply_promo", { basket_id, code: "SAVE10" });
    await tool("clear_cart", { basket_id });
    const cart = (await tool("add_to_cart", { basket_id, product_id: PRODUCT.id })).structuredContent;
    assert.equal(cart.promoCode, null);
    assert.equal(cart.total, 100);
  }));

test("MCP rejects a product id that is not one, and the basket stays usable", () =>
  withMcp(async (tool) => {
    const basket_id = (await tool("create_basket")).structuredContent.id;
    for (const product_id of ["", "."]) {
      assert.equal((await tool("add_to_cart", { basket_id, product_id })).isError, true, `"${product_id}"`);
    }
    const view = await tool("view_cart", { basket_id });
    assert.equal(view.isError ?? false, false, view.content[0].text);
    assert.deepEqual(view.structuredContent.items, []);
  }));

/** The real api-grpc, on the development database, which this only reads. */
test("MCP reads the catalogue over gRPC from a real api-grpc", async () => {
  // Without it api-grpc can only answer "internal error", which says nothing.
  assert.ok(
    existsSync(path.join(ROOT, "packages/db/prisma/dev.db")),
    "no development database: run `pnpm --filter @techstore/db db:push` then `seed`",
  );
  const grpcPort = await freePort();
  const grpc = start("api-grpc", ["--import", "tsx", "src/index.ts"], { PORT: String(grpcPort) });
  try {
    await healthy(`http://localhost:${grpcPort}/`, grpc, () => true);
    await withMcp(
      async (tool) => {
        const found = await tool("search_products", { backend: "grpc" });
        assert.equal(found.isError ?? false, false, found.content[0].text);
        const [product] = found.structuredContent.products;
        assert.ok(product, "no products: run `pnpm --filter @techstore/db seed`");
        const one = await tool("get_product", { product_id: product.id, backend: "grpc" });
        assert.deepEqual(one.structuredContent.product, product);
        const missing = await tool("get_product", { product_id: PRODUCT.id, backend: "grpc" });
        assert.match(missing.content[0].text, /No product with id/);
      },
      { GRPC_URL: `http://localhost:${grpcPort}` },
    );
  } finally {
    grpc.child.kill();
  }
});
