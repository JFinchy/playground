import assert from "node:assert/strict";
import { test } from "node:test";
import { createTickGenerator } from "../src/ticks.js";

const take = (seed: number, symbols: string[], n: number) => {
  const next = createTickGenerator(seed, symbols);
  return Array.from({ length: n }, next);
};

test("the same seed gives the same ticks", () => {
  assert.deepEqual(take(42, ["AAA", "BBB"], 50), take(42, ["AAA", "BBB"], 50));
});

test("different seeds give different prices", () => {
  assert.notDeepEqual(
    take(1, ["AAA"], 10).map((t) => t.price),
    take(2, ["AAA"], 10).map((t) => t.price),
  );
});

test("symbols take turns and change is the step from that symbol's last price", () => {
  const ticks = take(7, ["AAA", "BBB"], 20);
  assert.deepEqual(ticks.slice(0, 4).map((t) => t.symbol), ["AAA", "BBB", "AAA", "BBB"]);
  assert.deepEqual(ticks.map((t) => t.sequence), ticks.map((_, i) => i + 1));
  for (let i = 2; i < ticks.length; i++) {
    assert.ok(ticks[i].price > 0);
    assert.equal(ticks[i].change, Math.round((ticks[i].price - ticks[i - 2].price) * 100) / 100);
  }
});
