/**
 * Summaries for bench results that do not over-claim.
 *
 * Five runs per app are too few for confidence intervals, so the rule is the
 * plain one: app A is faster than app B on a metric only if A's slowest run
 * beats B's fastest run. Otherwise the two are reported as indistinguishable
 * ("≈"). An A/A run (the same app benched twice as two subjects) shows how far
 * apart identical code lands on this machine: the noise floor.
 */

export interface Summary {
  n: number;
  min: number;
  median: number;
  max: number;
}

export function summarize(values: (number | undefined)[]): Summary | undefined {
  const v = values.filter((x): x is number => x !== undefined && Number.isFinite(x)).sort((a, b) => a - b);
  if (!v.length) return undefined;
  const mid = Math.floor(v.length / 2);
  const median = v.length % 2 ? v[mid] : (v[mid - 1] + v[mid]) / 2;
  return { n: v.length, min: v[0], median, max: v[v.length - 1] };
}

/** True when every run of `a` is below every run of `b` (lower is better). */
export const beats = (a: Summary, b: Summary) => a.max < b.min;

/** Whether any pair separates. One tier does not mean none does: ranges chain. */
export function anySeparate(summaries: Record<string, Summary | undefined>): boolean {
  const known = Object.values(summaries).filter((s): s is Summary => !!s);
  return known.some((a) => known.some((b) => beats(a, b)));
}

/**
 * Groups subjects whose ranges overlap, directly or through others, fastest
 * group first: `<` between two groups holds for every run of every pair. Within
 * a group (listed by median) no claim is made.
 */
export function tiers(summaries: Record<string, Summary | undefined>): string[][] {
  const known = Object.entries(summaries)
    .filter((e): e is [string, Summary] => !!e[1])
    // By fastest run, so overlapping ranges are always met while their group is still last.
    .sort((a, b) => a[1].min - b[1].min);
  const out: { names: string[]; max: number }[] = [];
  for (const [name, s] of known) {
    const last = out[out.length - 1];
    if (last && s.min <= last.max) {
      last.names.push(name);
      last.max = Math.max(last.max, s.max);
    } else {
      out.push({ names: [name], max: s.max });
    }
  }
  return out.map((t) => t.names.sort((a, b) => summaries[a]!.median - summaries[b]!.median));
}

/** "next ≈ solid < react": `≈` within a group, `<` between groups. */
export const tierLine = (t: string[][]) => t.map((g) => g.join(" ≈ ")).join(" < ");

const round = (v: number) => (Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 10) / 10);

/** "35.9 (28.2–42.1)"; CLS-sized values keep three decimals. */
export function cell(s: Summary | undefined, small = false): string {
  if (!s) return "–";
  const f = (v: number) => (small ? v.toFixed(3) : String(round(v)));
  return s.min === s.max ? f(s.median) : `${f(s.median)} (${f(s.min)}–${f(s.max)})`;
}

/**
 * Overhead of `s` over the baseline: the median difference when the ranges do
 * not overlap, otherwise "≈" (no measurable difference on this machine).
 */
export function overhead(s: Summary | undefined, base: Summary | undefined): string {
  if (!s || !base) return "–";
  if (beats(base, s)) return `+${round(s.median - base.median)}`;
  if (beats(s, base)) return `${round(s.median - base.median)}`;
  return "≈";
}
