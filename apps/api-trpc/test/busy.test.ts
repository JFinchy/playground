/**
 * The other apps write to the same SQLite file. A query that gives up waiting for them
 * must fail that request only. Uses the development database. Test port: 3216.
 */
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { createHTTPServer } from "@trpc/server/adapters/standalone";
import { prisma } from "@techstore/db";
import { holdLock, recordQueryErrors, TIMED_OUT } from "../../../packages/db/src/testing";
import { createContext } from "../src/context";
import { appRouter } from "../src/router";

const BASE = "http://127.0.0.1:3216";
const errors = recordQueryErrors();
// index.ts listens on the storefronts' port as it is imported, so the router is served here.
const server = createHTTPServer({ router: appRouter, createContext });

before(async () => {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(3216, "127.0.0.1");
    server.once("listening", () => resolve());
  });
});
after(async () => {
  server.close();
  await prisma.$disconnect();
});

const reads = async () => {
  const replies = await Promise.all(
    ["/getProducts", `/getProduct?input=${encodeURIComponent('"no-such-id"')}`].map((path) => fetch(BASE + path)),
  );
  return replies.map((reply) => reply.status);
};

test("reads time out under a committing writer, then work again", async () => {
  const release = await holdLock("EXCLUSIVE");
  try {
    assert.deepEqual(await reads(), [500, 500]);
  } finally {
    await release();
  }
  assert.deepEqual(errors, [TIMED_OUT, TIMED_OUT]);
  assert.deepEqual(await reads(), [200, 200]);
});
