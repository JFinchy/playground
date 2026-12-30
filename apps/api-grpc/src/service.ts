import { randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { timestampFromDate, timestampNow } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError, type ServiceImpl } from "@connectrpc/connect";
import { Prisma, prisma, type Product } from "@techstore/db";
import { AddToCartSchema, PerformanceMetricSchema } from "@techstore/types";
import { z } from "zod";
import type { TechStoreService } from "./gen/techstore/v1/techstore_pb.js";
import { createTickGenerator } from "./ticks.js";

const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 500;
const MAX_METRICS = 100;

const id = z.string().uuid();
const addToCartInput = AddToCartSchema.extend({ cartId: id.or(z.literal("")) });
const telemetryInput = z.array(PerformanceMetricSchema).min(1).max(MAX_METRICS);
const listInput = z.object({
  pageSize: z.number().int().min(0).max(MAX_PAGE_SIZE),
  pageToken: id.or(z.literal("")),
});
const streamInput = z.object({
  symbols: z.array(z.string().regex(/^[A-Z][A-Z0-9.]{0,9}$/)).max(20),
  intervalMs: z.number().int().min(10).max(60_000).or(z.literal(0)),
  maxTicks: z.number().int().min(0),
});

let writeQueue: Promise<unknown> = Promise.resolve();

/**
 * Runs `work` in a transaction that already holds SQLite's write lock. Every
 * write goes through here, because Prisma 5 handles a busy SQLite badly: when a
 * model query times out on the lock, its engine panics, and a transaction caught
 * in that panic keeps the database locked until the process ends.
 *
 * - The first statement takes the lock, waiting while another process has it.
 *   It must be raw SQL: a raw query that times out just fails.
 * - Taking it first also avoids the read-then-write upgrade that SQLite refuses
 *   without waiting at all.
 * - Writes in this process take turns, so they never contend with each other.
 */
function writeTransaction<T>(work: (tx: Prisma.TransactionClient) => Promise<T>): Promise<T> {
  const result = writeQueue.then(() =>
    prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`UPDATE "Cart" SET "id" = "id" WHERE 0`;
        return work(tx);
      },
      // Longer than SQLite's 5 s busy wait, so that error is the one reported.
      { timeout: 15_000 },
    ),
  );
  writeQueue = result.catch(() => {});
  return result;
}

function parse<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new ConnectError(z.prettifyError(result.error), Code.InvalidArgument);
  }
  return result.data;
}

const toProduct = (row: Product) => ({
  ...row,
  createdAt: timestampFromDate(row.createdAt),
  updatedAt: timestampFromDate(row.updatedAt),
});

export function createService() {
  let activeStreams = 0;

  const impl: ServiceImpl<typeof TechStoreService> = {
    async listProducts(request) {
      const { pageSize, pageToken } = parse(listInput, request);
      const take = pageSize || DEFAULT_PAGE_SIZE;
      // Prisma returns an empty page for an unknown cursor, which would look
      // like the end of the list.
      if (pageToken && !(await prisma.product.findUnique({ where: { id: pageToken } }))) {
        throw new ConnectError("unknown page_token", Code.InvalidArgument);
      }
      // One extra row tells us whether there is a next page. The token is the
      // last id of this page, so the next query starts just after it.
      const rows = await prisma.product.findMany({
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        take: take + 1,
        ...(pageToken && { cursor: { id: pageToken }, skip: 1 }),
      });
      const page = rows.slice(0, take);
      return {
        products: page.map(toProduct),
        nextPageToken: rows.length > take ? page[page.length - 1].id : "",
      };
    },

    async getProduct(request) {
      const row = await prisma.product.findUnique({ where: { id: parse(id, request.id) } });
      if (!row) throw new ConnectError("product not found", Code.NotFound);
      return toProduct(row);
    },

    async addToCart(request) {
      const { cartId, productId, quantity } = parse(addToCartInput, {
        cartId: request.cartId,
        productId: request.productId,
        quantity: request.quantity,
      });

      // Any throw rolls the whole thing back, including a newly created cart.
      const cart = await writeTransaction(async (tx) => {
        let target = cartId;
        if (target) {
          const touched = await tx.cart.updateMany({ where: { id: target }, data: { updatedAt: new Date() } });
          if (touched.count === 0) throw new ConnectError("cart not found", Code.NotFound);
        } else {
          target = (await tx.cart.create({ data: {} })).id;
        }

        const product = await tx.product.findUnique({ where: { id: productId } });
        if (!product) throw new ConnectError("product not found", Code.NotFound);
        const outOfStock = new ConnectError(`only ${product.stock} in stock`, Code.FailedPrecondition);
        if (quantity > product.stock) throw outOfStock;

        const item = await tx.cartItem.upsert({
          where: { cartId_productId: { cartId: target, productId } },
          create: { cartId: target, productId, quantity },
          update: { quantity: { increment: quantity } },
        });
        if (item.quantity > product.stock) throw outOfStock;

        return tx.cart.findUniqueOrThrow({
          where: { id: target },
          include: { items: { include: { product: true } } },
        });
      });

      return {
        id: cart.id,
        items: cart.items.map((item) => ({ ...item, product: toProduct(item.product) })),
        createdAt: timestampFromDate(cart.createdAt),
        updatedAt: timestampFromDate(cart.updatedAt),
      };
    },

    async submitTelemetry(request) {
      const metrics = parse(telemetryInput, request.metrics);
      const rows = await writeTransaction((tx) =>
        Promise.all(metrics.map((data) => tx.performanceMetric.create({ data }))),
      );
      return {
        metrics: rows.map((row) => ({ ...row, createdAt: timestampFromDate(row.createdAt) })),
      };
    },

    async *streamStockPrices(request, context) {
      const { symbols, intervalMs, maxTicks } = parse(streamInput, request);
      const seed = request.seed ?? randomInt(2 ** 32);
      const nextTick = createTickGenerator(seed, symbols.length ? symbols : ["TECH"]);

      activeStreams++;
      try {
        for (;;) {
          const tick = nextTick();
          yield { ...tick, seed, time: timestampNow() };
          if (tick.sequence === maxTicks) return;
          // The signal fires when the client cancels or disconnects, when its
          // deadline passes and on shutdown, so the wait never outlives the call.
          await sleep(intervalMs || 1000, undefined, { signal: context.signal }).catch(() => {
            throw context.signal.reason;
          });
        }
      } finally {
        activeStreams--;
      }
    },
  };

  return { impl, activeStreams: () => activeStreams };
}
