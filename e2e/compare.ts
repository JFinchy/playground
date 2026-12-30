/** When two apps' probed values count as the same (see scripts/parity.ts). */
export type Value = string | number | null;

/** Two colors this close (RGB distance) render the same to the eye. */
export const COLOR_TOLERANCE = 6;
/** Sizes within this many px count as equal (sub-pixel rounding, font metrics). */
export const PX_TOLERANCE = 2;
/** Counts of things, not sizes: a missing product is not a rounding error. */
const EXACT = new Set(["products.count", "grid.columns"]);

const parseRgb = (v: string) => v.match(/[\d.]+/g)?.map(Number) ?? [];

export function same(key: string, a: Value, b: Value): boolean {
  if (a === null || b === null) return a === b;
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= (EXACT.has(key) ? 0 : PX_TOLERANCE);
  const sa = String(a);
  const sb = String(b);
  if (/^rgba?\(/.test(sa) && /^rgba?\(/.test(sb)) {
    const [x, y] = [parseRgb(sa), parseRgb(sb)];
    if (x.length !== y.length) return false;
    const [ax = 1, ay = 1] = [x[3], y[3]];
    return Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) <= COLOR_TOLERANCE && Math.abs(ax - ay) < 0.05;
  }
  return sa === sb;
}
