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

export function verdict({ react, vanilla }: { react: readonly number[]; vanilla: readonly number[] }): string {
  if (!react.length || !vanilla.length) return 'not measured'
  if (Math.max(...react) < Math.min(...vanilla)) return 'react lower'
  if (Math.max(...vanilla) < Math.min(...react)) return 'vanilla lower'
  return 'no difference shown (ranges overlap)'
}
