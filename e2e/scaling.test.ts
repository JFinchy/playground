import assert from "node:assert/strict";
import test from "node:test";
import { scaleProducts, type PerformanceMetric, type Product } from "@techstore/types";
import { scalingReport } from "./scaling";
import { summarize } from "./stats";

type MetricName = PerformanceMetric["metricName"];
type Sample = Partial<Record<MetricName, number>>;
const counts = [50, 500, 5000];
const runs = 3;

function report(samples: Record<string, Sample[]>) {
  const summaries = Object.fromEntries(
    Object.entries(samples).map(([key, rows]) => [key, { TTFB: summarize(rows.map((row) => row.TTFB)) }]),
  );
  return scalingReport(summaries, samples, counts, runs);
}

function powerLawSamples(exponent: number): Record<string, Sample[]> {
  return Object.fromEntries(
    counts.map((count) => [
      `vanilla@${count}`,
      Array.from({ length: runs }, () => ({ TTFB: 3 * count ** exponent })),
    ]),
  );
}

test("fits a complete power law per round and reports perfect fit quality", () => {
  const result = report(powerLawSamples(1.5));
  const fit = result.exponents.vanilla.TTFB;
  assert.ok(fit);
  assert.ok(Math.abs(fit.exponent.median - 1.5) < 1e-10);
  assert.equal(fit.rSquared.median, 1);
  assert.match(result.table, /1\.50 \(1\.50–1\.50\); R² 1\.00/);
  assert.doesNotMatch(result.svg, /fill="#fff" stroke="#2a78d6"/);
});

test("does not fit two surviving counts or connect a line across a missing count", () => {
  const samples = powerLawSamples(1);
  samples["vanilla@500"] = [{}, {}, {}];
  const result = report(samples);
  assert.equal(result.exponents.vanilla.TTFB, undefined);
  assert.doesNotMatch(result.svg, /<polyline/);
  assert.match(result.svg, /500 cards: Response \(TTFB\) no data/);
});

test("withholds exponents and marks partial medians when any round is censored", () => {
  const samples = powerLawSamples(1);
  samples["vanilla@500"][1] = {};
  const result = report(samples);
  assert.equal(result.exponents.vanilla.TTFB, undefined);
  assert.match(result.svg, /fill="#fff" stroke="#2a78d6"/);
  assert.match(result.svg, /hollow markers have fewer than 3 successful samples/);
});

const products: Product[] = [
  {
    id: "00000000-0000-4000-8000-000000000001",
    name: "One",
    description: "First",
    price: 1,
    image: "https://example.com/1.png",
    stock: 1,
  },
  {
    id: "00000000-0000-4000-8000-000000000002",
    name: "Two",
    description: "Second",
    price: 2,
    image: "https://example.com/2.png",
    stock: 2,
  },
];

test("catalogue scaling repeats IDs with distinct card objects", () => {
  const scaled = scaleProducts(products, "5");
  assert.equal(scaled.length, 5);
  assert.deepEqual(scaled.map((product) => product.id), [products[0].id, products[1].id, products[0].id, products[1].id, products[0].id]);
  assert.notStrictEqual(scaled[0], products[0]);
  assert.notStrictEqual(scaled[0], scaled[2]);
});

test("catalogue counts preserve defaults, floor fractions, cap allocation, and allow zero", () => {
  for (const count of [
    undefined,
    null,
    "",
    "  ",
    "-1",
    "-0",
    "+5",
    ".5",
    "1.",
    "0x10",
    "1e3",
    "5.5\n",
    "not-a-number",
  ]) {
    assert.strictEqual(scaleProducts(products, count), products);
  }
  assert.equal(scaleProducts(products, "02.9").length, 2);
  assert.equal(scaleProducts(products, "999999999").length, 5000);
  assert.equal(scaleProducts(products, "9".repeat(400)).length, 5000);
  assert.deepEqual(scaleProducts(products, "0"), []);
  assert.strictEqual(scaleProducts([], "5").length, 0);
});
