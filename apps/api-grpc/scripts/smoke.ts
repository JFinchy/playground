/**
 * Calls every RPC with a real client over Connect, gRPC and gRPC-Web, on
 * HTTP/1.1 and HTTP/2. Needs a seeded database. Starts its own server on PORT
 * (default: any free port), or tests a running one:
 *
 *   API_GRPC_URL=http://localhost:3004 pnpm smoke
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { Code, ConnectError } from "@connectrpc/connect";
import { prisma } from "@techstore/db";
import { createApiServer, type ApiServer } from "../src/server.js";
import { connectClient, TRANSPORTS, type StoreClient } from "./transports.js";

// A hung call must fail the run, not stall it.
setTimeout(() => {
  console.error("smoke: timed out after 60s");
  process.exit(1);
}, 60_000).unref();

let server: ApiServer | undefined;
let baseUrl = process.env.API_GRPC_URL;
if (!baseUrl) {
  server = createApiServer();
  baseUrl = `http://127.0.0.1:${await server.listen(Number(process.env.PORT ?? 0))}`;
}

const session = randomUUID();
const cartIds: string[] = [];
let failures = 0;

async function check(label: string, run: () => Promise<void>): Promise<void> {
  try {
    await run();
    console.log(`  ok   ${label}`);
  } catch (error) {
    failures++;
    console.log(`  FAIL ${label}: ${error instanceof Error ? error.message : error}`);
  }
}

const withCode = (expected: Code) => (error: unknown) => {
  assert.equal(Code[ConnectError.from(error).code], Code[expected], String(error));
  return true;
};

async function productInStock(client: StoreClient): Promise<string> {
  const { products } = await client.listProducts({ pageSize: 500 });
  const product = products.find((p) => p.stock >= 2);
  assert.ok(product, "no product with 2 or more in stock; run `pnpm --filter @techstore/db seed`");
  return product.id;
}

async function cancels(client: StoreClient): Promise<void> {
  const abort = new AbortController();
  let received = 0;
  await assert.rejects(async () => {
    const stream = client.streamStockPrices({ intervalMs: 20 }, { signal: abort.signal });
    for await (const _ of stream) {
      if (++received === 3) abort.abort();
    }
  }, withCode(Code.Canceled));
  assert.equal(received, 3);

  // Only a server in this process can be asked whether its stream stopped.
  if (!server) return;
  for (let waited = 0; server.activeStreams() > 0 && waited < 2000; waited += 10) await sleep(10);
  assert.equal(server.activeStreams(), 0, "the server's stream is still running");
}

for (const transport of TRANSPORTS) {
  console.log(transport.name);
  const client = connectClient(baseUrl, transport);
  let productId = "";

  await check("ListProducts", async () => {
    productId = await productInStock(client);
  });
  await check("GetProduct", async () => {
    assert.equal((await client.getProduct({ id: productId })).id, productId);
  });
  await check("AddToCart", async () => {
    const cart = await client.addToCart({ productId });
    cartIds.push(cart.id);
    const again = await client.addToCart({ cartId: cart.id, productId });
    assert.equal(again.items[0]?.quantity, 2);
  });
  await check("SubmitTelemetry", async () => {
    const metric = { framework: "api-grpc-smoke", metricName: "LCP", value: 1, path: "/smoke", testSession: session };
    assert.equal((await client.submitTelemetry({ metrics: [metric] })).metrics.length, 1);
  });
  await check("StreamStockPrices", async () => {
    const run = async () => {
      const prices: number[] = [];
      for await (const tick of client.streamStockPrices({ seed: 1, maxTicks: 3, intervalMs: 20 })) {
        prices.push(tick.price);
      }
      return prices;
    };
    const prices = await run();
    assert.equal(prices.length, 3);
    assert.deepEqual(await run(), prices, "the same seed gave different prices");
  });
  await check("StreamStockPrices cancellation", () => cancels(client));
  await check("errors: NotFound and InvalidArgument", async () => {
    await assert.rejects(client.getProduct({ id: randomUUID() }), withCode(Code.NotFound));
    await assert.rejects(client.getProduct({ id: "not-a-uuid" }), withCode(Code.InvalidArgument));
  });
}

await server?.close();

// Remove only what this run wrote, so it does not show up in the dashboard.
try {
  await prisma.cartItem.deleteMany({ where: { cartId: { in: cartIds } } });
  await prisma.cart.deleteMany({ where: { id: { in: cartIds } } });
  await prisma.performanceMetric.deleteMany({ where: { testSession: session } });
  await prisma.$disconnect();
} catch (error) {
  console.warn("smoke: could not clean up its test rows:", error);
}

console.log(failures === 0 ? "\nsmoke passed" : `\nsmoke FAILED: ${failures} check(s)`);
process.exit(failures === 0 ? 0 : 1);
