/** The arithmetic of the bench, kept apart so that it can be tested. */

export interface Shift {
  readonly startTime: number
  readonly value: number
}

/** Cumulative Layout Shift: the worst window of shifts less than 1 s apart and 5 s long. */
export function cls(shifts: readonly Shift[]): number {
  let worst = 0
  let sum = 0
  let first = -Infinity
  let last = -Infinity
  for (const { startTime, value } of shifts) {
    if (startTime - last >= 1000 || startTime - first >= 5000) {
      sum = 0
      first = startTime
    }
    sum += value
    last = startTime
    worst = Math.max(worst, sum)
  }
  return worst
}

const sorted = (values: readonly number[]) => [...values].sort((a, b) => a - b)

export function percentile(values: readonly number[], share: number): number {
  const ordered = sorted(values)
  return ordered[Math.max(0, Math.ceil(share * ordered.length) - 1)]!
}

export function range(values: readonly number[]): { min: number; median: number; max: number } {
  const ordered = sorted(values)
  const middle = (ordered.length - 1) / 2
  return {
    min: ordered[0]!,
    median: (ordered[Math.floor(middle)]! + ordered[Math.ceil(middle)]!) / 2,
    max: ordered.at(-1)!,
  }
}

/** Every pair whose ranges do not overlap, as "lower < higher, …". */
export function verdict(values: Readonly<Record<string, readonly number[]>>): string {
  const entries = Object.entries(values)
  if (entries.some(([, list]) => !list.length)) return 'not measured'
  const calls = entries.flatMap(([name, list]) => {
    const higher = entries.filter(([, other]) => Math.max(...list) < Math.min(...other)).map(([other]) => other)
    return higher.length ? [`${name} < ${higher.join(', ')}`] : []
  })
  return calls.join('; ') || 'no difference shown (ranges overlap)'
}

/**
 * The order to run the renderers in for one round: a Williams square, so that with an even number
 * of renderers none always runs first or always follows the same one.
 */
export function order<T>(names: readonly T[], round: number): T[] {
  const n = names.length
  // 0, 1, n-1, 2, n-2, …: every step between neighbours is a different distance.
  return names.map((_, i) => names[((i % 2 ? (i + 1) / 2 : n - i / 2) + round) % n]!)
}
