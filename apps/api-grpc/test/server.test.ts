import assert from "node:assert/strict";
import { request as httpRequest, type IncomingHttpHeaders } from "node:http";
import { connect as connectHttp2 } from "node:http2";
import { connect } from "node:net";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { Code, ConnectError } from "@connectrpc/connect";
import { prisma, PrismaClient } from "@techstore/db";
import { connectClient, TRANSPORTS, type StoreClient } from "../scripts/transports.js";
import { createApiServer, type ApiServer } from "../src/server.js";

let server: ApiServer;
let port: number;
let baseUrl: string;
let productId: string;
const cartIds: string[] = [];
const session = randomUUID();

const code = (expected: Code) => (error: unknown) => {
  assert.equal(Code[ConnectError.from(error).code], Code[expected], String(error));
  return true;
};

// With PORT set, every server this file starts gets its own port at or above it.
let nextPort = Number(process.env.PORT ?? 0);
const testPort = () => (nextPort === 0 ? 0 : nextPort++);

async function until(condition: () => boolean, ms = 2000): Promise<boolean> {
  const end = Date.now() + ms;
  while (!condition() && Date.now() < end) await sleep(10);
  return condition();
}

before(async () => {
  server = createApiServer();
  port = await server.listen(testPort());
  baseUrl = `http://127.0.0.1:${port}`;
  const product = await prisma.product.create({
    data: { name: "api-grpc test", description: "fixture", price: 9.5, image: "https://example.com/x.png", stock: 10 },
  });
  productId = product.id;
});

after(async () => {
  await server.close();
  await prisma.cartItem.deleteMany({ where: { productId } });
  await prisma.cart.deleteMany({ where: { id: { in: cartIds } } });
  await prisma.product.delete({ where: { id: productId } });
  await prisma.performanceMetric.deleteMany({ where: { testSession: session } });
  await prisma.$disconnect();
});

const metric = { framework: "api-grpc-test", metricName: "LCP", value: 12.5, path: "/", testSession: session };

for (const transport of TRANSPORTS) {
  describe(transport.name, () => {
    let client: StoreClient;
    before(() => {
      client = connectClient(baseUrl, transport);
    });

    test("ListProducts pages through the catalogue", async () => {
      const first = await client.listProducts({ pageSize: 1 });
      assert.equal(first.products.length, 1);
      assert.ok(first.nextPageToken);
      const second = await client.listProducts({ pageSize: 1, pageToken: first.nextPageToken });
      assert.notEqual(second.products[0]?.id, first.products[0].id);
    });

    test("GetProduct returns the row", async () => {
      const product = await client.getProduct({ id: productId });
      assert.equal(product.name, "api-grpc test");
      assert.equal(product.price, 9.5);
      assert.ok(product.createdAt);
    });

    test("errors carry Connect codes", async () => {
      await assert.rejects(client.getProduct({ id: "nope" }), code(Code.InvalidArgument));
      await assert.rejects(client.getProduct({ id: randomUUID() }), code(Code.NotFound));
    });

    test("AddToCart creates a cart, then adds to it", async () => {
      const cart = await client.addToCart({ productId });
      cartIds.push(cart.id);
      assert.equal(cart.items[0].quantity, 1);
      assert.equal(cart.items[0].product?.id, productId);
      const again = await client.addToCart({ cartId: cart.id, productId, quantity: 2 });
      assert.equal(again.id, cart.id);
      assert.equal(again.items.length, 1);
      assert.equal(again.items[0].quantity, 3);
    });

    test("SubmitTelemetry stores the batch", async () => {
      const response = await client.submitTelemetry({ metrics: [metric] });
      assert.equal(response.metrics.length, 1);
      assert.ok(response.metrics[0].id);
    });

    test("StreamStockPrices replays a seed and ends at max_ticks", async () => {
      const run = async () => {
        const prices: number[] = [];
        for await (const tick of client.streamStockPrices({ seed: 5, maxTicks: 4, intervalMs: 10 })) {
          prices.push(tick.price);
        }
        return prices;
      };
      const prices = await run();
      assert.equal(prices.length, 4);
      assert.deepEqual(await run(), prices);
    });

    test("cancelling stops the server's stream", async () => {
      const abort = new AbortController();
      let received = 0;
      await assert.rejects(async () => {
        const stream = client.streamStockPrices({ intervalMs: 10 }, { signal: abort.signal });
        for await (const _ of stream) {
          assert.equal(server.activeStreams(), 1);
          if (++received === 3) abort.abort();
        }
      }, code(Code.Canceled));
      assert.equal(received, 3);
      assert.ok(await until(() => server.activeStreams() === 0), "server stream still running");
    });

    test("cancelling during a long interval does not wait for it", async () => {
      const abort = new AbortController();
      await assert.rejects(async () => {
        const stream = client.streamStockPrices({ intervalMs: 60_000 }, { signal: abort.signal });
        for await (const _ of stream) abort.abort();
      }, code(Code.Canceled));
      assert.ok(await until(() => server.activeStreams() === 0), "server stream still running");
    });
  });
}

describe("validation", () => {
  let client: StoreClient;
  before(() => {
    client = connectClient(baseUrl, TRANSPORTS[0]);
  });

  test("ListProducts", async () => {
    await assert.rejects(client.listProducts({ pageSize: -1 }), code(Code.InvalidArgument));
    await assert.rejects(client.listProducts({ pageSize: 501 }), code(Code.InvalidArgument));
    await assert.rejects(client.listProducts({ pageToken: randomUUID() }), code(Code.InvalidArgument));
  });

  test("AddToCart", async () => {
    await assert.rejects(client.addToCart({ productId: "x" }), code(Code.InvalidArgument));
    await assert.rejects(client.addToCart({ productId, quantity: 0 }), code(Code.InvalidArgument));
    await assert.rejects(client.addToCart({ productId, quantity: -2 }), code(Code.InvalidArgument));
    await assert.rejects(client.addToCart({ productId, cartId: "x" }), code(Code.InvalidArgument));
    await assert.rejects(client.addToCart({ productId: randomUUID() }), code(Code.NotFound));
    await assert.rejects(client.addToCart({ productId, cartId: randomUUID() }), code(Code.NotFound));
    await assert.rejects(client.addToCart({ productId, quantity: 2_147_483_647 }), code(Code.FailedPrecondition));
  });

  test("AddToCart never exceeds stock, and a refusal changes nothing", async () => {
    const before = await prisma.cart.count();
    await assert.rejects(client.addToCart({ productId, quantity: 11 }), code(Code.FailedPrecondition));
    assert.equal(await prisma.cart.count(), before, "a refused add left an empty cart");

    const cart = await client.addToCart({ productId, quantity: 8 });
    cartIds.push(cart.id);
    await assert.rejects(client.addToCart({ cartId: cart.id, productId, quantity: 3 }), code(Code.FailedPrecondition));
    const item = await prisma.cartItem.findFirstOrThrow({ where: { cartId: cart.id } });
    assert.equal(item.quantity, 8);
  });

  test("concurrent AddToCart calls on one cart are all counted, up to stock", async () => {
    const cart = await client.addToCart({ productId });
    cartIds.push(cart.id);
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () => client.addToCart({ cartId: cart.id, productId })),
    );
    for (const result of results) {
      if (result.status === "rejected") code(Code.FailedPrecondition)(result.reason);
    }
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 9);
    const item = await prisma.cartItem.findFirstOrThrow({ where: { cartId: cart.id } });
    assert.equal(item.quantity, 10);
  });

  test("concurrent calls that create carts and store telemetry all succeed", async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, async () => {
        const [cart] = await Promise.all([
          client.addToCart({ productId }),
          client.submitTelemetry({ metrics: [metric, metric] }),
        ]);
        return cart.id;
      }),
    );
    cartIds.push(...results);
    assert.equal(new Set(results).size, 10);
  });

  // api-rest and the other APIs write to the same SQLite file.
  test("AddToCart waits while another client holds the database write lock", async () => {
    const other = new PrismaClient();
    let locked!: () => void;
    const isLocked = new Promise<void>((resolve) => (locked = resolve));
    const writing = other.$transaction(async (tx) => {
      await tx.product.update({ where: { id: productId }, data: { description: "locked" } });
      locked();
      await sleep(500);
    });
    try {
      await isLocked;
      const cart = await client.addToCart({ productId });
      cartIds.push(cart.id);
      const again = await client.addToCart({ cartId: cart.id, productId });
      assert.equal(again.items[0].quantity, 2);
    } finally {
      await writing;
      await other.$disconnect();
    }
  });

  test("a write lock held past SQLite's timeout gives Unavailable, then recovers", async () => {
    const other = new PrismaClient();
    const hold = async () => {
      let locked!: () => void;
      const isLocked = new Promise<void>((resolve) => (locked = resolve));
      const done = other.$transaction(
        async (tx) => {
          await tx.product.update({ where: { id: productId }, data: { description: "locked" } });
          locked();
          await sleep(6_500);
        },
        { timeout: 15_000 },
      );
      await isLocked;
      return { done };
    };
    try {
      for (const call of [
        async () => cartIds.push((await client.addToCart({ productId })).id),
        () => client.submitTelemetry({ metrics: [metric] }),
      ]) {
        const { done } = await hold();
        await assert.rejects(call(), code(Code.Unavailable));
        await done;
        await call();
        // Nothing in this server is still holding the lock.
        await other.product.update({ where: { id: productId }, data: { description: "fixture" } });
      }
    } finally {
      await other.$disconnect();
    }
  });

  test("SubmitTelemetry rejects the whole batch", async () => {
    const stored = () => prisma.performanceMetric.count({ where: { testSession: session } });
    const before = await stored();
    for (const metrics of [
      [],
      [metric, { ...metric, metricName: "NOPE" }],
      [{ ...metric, framework: "" }],
      [{ ...metric, value: Number.NaN }],
      [{ ...metric, testSession: "x" }],
      Array.from({ length: 101 }, () => metric),
    ]) {
      await assert.rejects(client.submitTelemetry({ metrics }), code(Code.InvalidArgument));
    }
    assert.equal(await stored(), before);
  });

  test("StreamStockPrices", async () => {
    for (const request of [
      { intervalMs: 5 },
      { intervalMs: 60_001 },
      { maxTicks: -1 },
      { symbols: ["lower"] },
      { symbols: Array.from({ length: 21 }, (_, i) => `S${i}`) },
    ]) {
      await assert.rejects(async () => {
        for await (const _ of client.streamStockPrices(request)) break;
      }, code(Code.InvalidArgument));
    }
  });
});

describe("one port, two HTTP versions", () => {
  // Resolves with the first HTTP/1.1 response text, or for HTTP/2 with "ack" once
  // the server acknowledges our SETTINGS (which it can only do after reading the
  // preface), or "goaway" if it gives up.
  const reply = (chunks: string[]) =>
    new Promise<string>((resolve, reject) => {
      const socket = connect(port, "127.0.0.1", async () => {
        for (const chunk of chunks) {
          socket.write(chunk);
          await sleep(30);
        }
      });
      let received = Buffer.alloc(0);
      const done = (answer: string) => {
        resolve(answer);
        socket.destroy();
      };
      socket.on("data", (data) => {
        received = Buffer.concat([received, data]);
        if (received.subarray(0, 5).toString() === "HTTP/") return done(received.toString("latin1"));
        // HTTP/2 frames: 3 bytes length, type, flags, 4 bytes stream id.
        for (let at = 0; at + 9 <= received.length; at += 9 + received.readUIntBE(at, 3)) {
          if (received[at + 3] === 4 && received[at + 4] === 1) return done("ack");
          if (received[at + 3] === 7) return done("goaway");
        }
      });
      socket.once("error", reject);
    });

  test("an HTTP/1.1 request split inside its first bytes", async () => {
    // "P" alone could still be the start of the HTTP/2 preface.
    const answer = await reply(["P", "OST /nothing HTTP/1.1\r\nHost: localhost\r\nContent-Length: 0\r\n\r\n"]);
    assert.match(answer, /^HTTP\/1\.1 404/);
  });

  test("an HTTP/2 preface split inside its first bytes", async () => {
    const answer = await reply(["PR", "I * HTTP/2.0\r\n\r\nSM\r\n\r\n", "\x00\x00\x00\x04\x00\x00\x00\x00\x00"]);
    assert.match(answer, /ack/);
  });

  test("an HTTP/1.1 client that never finishes its headers is timed out", async (t) => {
    const other = createApiServer({ headersTimeoutMs: 500 });
    t.after(() => other.close());
    const otherPort = await other.listen(testPort());
    const answer = await new Promise<string>((resolve) => {
      const socket = connect(otherPort, "127.0.0.1", () => socket.write("POST / HTTP/1.1\r\nHost: x\r\n"));
      const giveUp = setTimeout(() => (resolve("still open"), socket.destroy()), 3000);
      socket.on("data", (data) => (clearTimeout(giveUp), resolve(String(data)), socket.destroy()));
    });
    assert.match(answer, /^HTTP\/1\.1 408/);
  });

});

// No authentication: a web page from elsewhere, or a name rebound to 127.0.0.1, is refused.
describe("only this machine may call", () => {
  const path = "/techstore.v1.TechStoreService/GetProduct";

  /** fetch will not set Host, so this asks with node:http. */
  const ask = (headers: Record<string, string>, { at = port, method = "POST" } = {}) =>
    new Promise<{ status?: number; headers: IncomingHttpHeaders }>((resolve, reject) => {
      const request = httpRequest({ host: "127.0.0.1", port: at, path, method, headers }, (response) => {
        response.resume();
        resolve({ status: response.statusCode, headers: response.headers });
      });
      request.once("error", reject);
      if (method !== "POST") return void request.end();
      request.setHeader("content-type", "application/json");
      request.end(JSON.stringify({ id: productId }));
    });

  const preflight = (origin: string) =>
    ask({ origin, "access-control-request-method": "POST" }, { method: "OPTIONS" });

  test("pages served from this machine may call cross-origin", async () => {
    for (const origin of ["http://localhost:4000", "https://127.0.0.1:4001", "http://[::1]:4002"]) {
      const allowed = await preflight(origin);
      assert.equal(allowed.headers["access-control-allow-origin"], origin);
      assert.match(String(allowed.headers["access-control-allow-headers"]), /Connect-Protocol-Version/i);
      assert.equal((await ask({ origin })).status, 200);
    }
  });

  test("other origins are refused, preflight and call alike", async () => {
    for (const origin of ["https://evil.example", "http://localhost.evil.example", "null"]) {
      for (const reply of [await preflight(origin), await ask({ origin })]) {
        assert.equal(reply.status, 403, origin);
        assert.equal(reply.headers["access-control-allow-origin"], undefined);
      }
    }
  });

  test("every protocol reports it as PermissionDenied, and nothing runs", async () => {
    const carts = await prisma.cart.count();
    for (const transport of TRANSPORTS) {
      const client = connectClient(baseUrl, transport);
      await assert.rejects(
        client.addToCart({ productId }, { headers: { origin: "https://evil.example" } }),
        code(Code.PermissionDenied),
      );
    }
    assert.equal(await prisma.cart.count(), carts);
  });

  test("a Host that is not this machine is refused, over both HTTP versions", async () => {
    assert.equal((await ask({ host: `evil.example:${port}` })).status, 403);
    for (const host of [`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]) {
      assert.equal((await ask({ host })).status, 200, host);
    }

    const session = connectHttp2(baseUrl);
    try {
      const status = await new Promise((resolve, reject) => {
        const stream = session.request({ ":method": "POST", ":path": path, ":authority": "evil.example" });
        stream.once("response", (headers) => resolve(headers[":status"]));
        stream.once("error", reject);
        stream.end();
      });
      assert.equal(status, 403);
    } finally {
      session.close();
    }
  });

  // HOST=0.0.0.0 asks to be reachable under other names; other sites' pages still are not let in.
  test("bound beyond loopback, any Host is served but not any Origin", async (t) => {
    const open = createApiServer();
    t.after(() => open.close());
    const at = await open.listen(testPort(), "0.0.0.0");
    assert.equal((await ask({ host: `box.local:${at}` }, { at })).status, 200);
    assert.equal((await ask({ origin: "https://evil.example" }, { at })).status, 403);
  });
});

describe("shutdown", () => {
  test("close() ends open streams with Unavailable and returns", { timeout: 10_000 }, async (t) => {
    for (const transport of TRANSPORTS) {
      const other = createApiServer();
      t.after(() => other.close());
      const otherPort = await other.listen(testPort());
      const client = connectClient(`http://127.0.0.1:${otherPort}`, transport);
      let closed: Promise<void> | undefined;
      await assert.rejects(async () => {
        for await (const _ of client.streamStockPrices({ intervalMs: 10 })) closed ??= other.close();
      }, code(Code.Unavailable));
      await closed;
      assert.equal(other.activeStreams(), 0);
    }
  });
});
