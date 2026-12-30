import assert from "node:assert/strict";
import test from "node:test";
import { anySeparate, summarize, tiers } from "./stats";

const range = (min: number, median: number, max: number) => summarize([min, median, max]);

test("apps whose ranges overlap are never printed as ordered, even through a third", () => {
  // README's own "products painted" ranges: vanilla overlaps svelte, but solid sorts between them.
  const groups = tiers({
    vanilla: range(95, 100, 107),
    solid: range(112, 113, 134),
    leptos: range(111, 114, 121),
    svelte: range(104, 115, 122),
    phoenix: range(115, 118, 124),
    next: range(140, 145, 148),
    react: range(338, 366, 374),
  });
  assert.deepEqual(groups, [["vanilla", "solid", "leptos", "svelte", "phoenix"], ["next"], ["react"]]);
});

test("disjoint ranges stay separate, fastest first", () => {
  assert.deepEqual(tiers({ slow: range(20, 21, 22), fast: range(1, 2, 3), none: undefined }), [["fast"], ["slow"]]);
});

test("a pair that separates is not hidden by a third app overlapping both", () => {
  const chained = { react: range(33, 40, 42), svelte: range(34, 40, 58), phoenix: range(45, 49, 50) };
  assert.equal(tiers(chained).length, 1);
  assert.equal(anySeparate(chained), true);
  assert.equal(anySeparate({ a: range(1, 2, 3), b: range(2, 3, 4), none: undefined }), false);
});
