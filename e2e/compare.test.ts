import assert from "node:assert/strict";
import test from "node:test";
import { same } from "./compare";

test("counts must match exactly", () => {
  assert.equal(same("products.count", 12, 10), false);
  assert.equal(same("grid.columns", 4, 3), false);
  assert.equal(same("products.count", 12, 12), true);
});

test("sizes and colours keep their rounding tolerance", () => {
  assert.equal(same("card.width", 280, 281), true);
  assert.equal(same("card.width", 280, 284), false);
  assert.equal(same("header.background", "rgb(255, 255, 255)", "rgb(253, 253, 253)"), true);
  assert.equal(same("header.background", "rgb(255, 255, 255)", "rgb(200, 200, 200)"), false);
  assert.equal(same("add.text", null, "Add"), false);
});
