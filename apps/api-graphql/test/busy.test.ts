/**
 * The other apps write to the same SQLite file. A query that gives up waiting for them
 * must fail that request only. Uses the development database. Test port: 3217.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, test } from "node:test";
import { prisma } from "@techstore/db";
import { createYoga } from "graphql-yoga";
import { holdLock, recordQueryErrors, TIMED_OUT } from "../../../packages/db/src/testing";
import { schema } from "../src/schema";

const URL_ = "http://127.0.0.1:3217/graphql";
const errors = recordQueryErrors();
// index.ts listens on the storefronts' port as it is imported, so the schema is served here.
const server = createServer(createYoga({ schema, logging: false }));

before(async () => {
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(3217, "127.0.0.1", resolve);
  });
});
after(async () => {
  server.close();
  await prisma.$disconnect();
});

/** Whether each query was answered without errors. */
const reads = () =>
  Promise.all(
    ["{ products { id } }", '{ product(id: "no-such-id") { id } }'].map(async (query) => {
      const reply = await fetch(URL_, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query }),
      });
      return !((await reply.json()) as { errors?: unknown }).errors;
    }),
  );

test("reads time out under a committing writer, then work again", async () => {
  const release = await holdLock("EXCLUSIVE");
  try {
    assert.deepEqual(await reads(), [false, false]);
  } finally {
    await release();
  }
  assert.deepEqual(errors, [TIMED_OUT, TIMED_OUT]);
  assert.deepEqual(await reads(), [true, true]);
});
