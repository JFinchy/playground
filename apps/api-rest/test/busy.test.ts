/**
 * The other apps write to the same SQLite file. A query that gives up waiting for them
 * must fail that request only. Uses the development database. Test port: 3215.
 */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import { after, before, beforeEach, test } from "node:test";
import { prisma } from "@techstore/db";
import { holdLock, recordQueryErrors, TIMED_OUT } from "../../../packages/db/src/testing";
import { app } from "../src/app";

const BASE = "http://127.0.0.1:3215";
const session = randomUUID();
const errors = recordQueryErrors();
let server: Server;

before(async () => {
  await new Promise<void>((resolve, reject) => {
    server = app.listen(3215, "127.0.0.1", (error) => (error ? reject(error) : resolve()));
  });
});
beforeEach(() => void errors.splice(0));
after(async () => {
  server?.close();
  await prisma.performanceMetric.deleteMany({ where: { testSession: session } });
  await prisma.$disconnect();
});

const statuses = (replies: Response[]) => replies.map((reply) => reply.status);

const reads = () =>
  Promise.all(
    ["/products", `/products/${session}`, `/telemetry?testSession=${session}`].map((path) => fetch(BASE + path)),
  );

const metric = { framework: "busy-test", metricName: "LCP", value: 1, path: "/", testSession: session };

const record = (body: unknown = metric) =>
  fetch(`${BASE}/telemetry`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });

const answer = async (reply: Response) => [reply.status, await reply.json()];

test("reads time out under a committing writer, then work again", async () => {
  const release = await holdLock("EXCLUSIVE");
  try {
    assert.deepEqual(statuses(await reads()), [500, 500, 500]);
  } finally {
    await release();
  }
  assert.deepEqual(errors, [TIMED_OUT, TIMED_OUT, TIMED_OUT]);
  assert.deepEqual(statuses(await reads()), [200, 404, 200]);
});

test("POST /telemetry keeps working after it met a busy database", async () => {
  const release = await holdLock("IMMEDIATE");
  try {
    assert.deepEqual(await answer(await record()), [503, { error: "The database is busy; try again" }]);
  } finally {
    await release();
  }
  const later: number[] = [];
  for (let i = 0; i < 10; i++) later.push((await record()).status);
  assert.deepEqual(later, Array(10).fill(201));
  assert.deepEqual(errors, [TIMED_OUT]);
});

test("POST /telemetry blames the payload only when it is the payload", async () => {
  assert.deepEqual(await answer(await record({ ...metric, metricName: "NOPE" })), [
    400,
    { error: "Invalid telemetry payload" },
  ]);
  // Any other failure of the write is the server's, not the sender's.
  let fail = true;
  prisma.$use(async (params, next) => {
    if (fail && params.action === "createMany") throw new Error("boom");
    return next(params);
  });
  try {
    assert.deepEqual(await answer(await record()), [500, { error: "Could not store the telemetry" }]);
  } finally {
    fail = false;
  }
});
