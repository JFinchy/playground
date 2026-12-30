/** A recorded model stream. `at` is milliseconds from the start of the stream. */
export interface Recording {
  readonly name: string
  readonly description: string
  readonly chunks: readonly { readonly at: number; readonly data: string }[]
}

export interface Clock {
  now(): number
  setTimeout(callback: () => void, ms: number): unknown
  clearTimeout(handle: unknown): void
}

/** Where chunks go. A `StreamUi` is one. */
export interface Sink {
  push(chunk: string): unknown
  end(): unknown
}

export interface ReplayOptions {
  clock?: Clock
  /** 2 is twice as fast; `Infinity` leaves no gaps. Each chunk still gets its own timer. */
  speed?: number
}

export interface Playback {
  readonly done: Promise<'completed' | 'cancelled'>
  cancel(): void
}

const realClock: Clock = {
  now: () => performance.now(),
  setTimeout: (callback, ms) => globalThis.setTimeout(callback, ms),
  clearTimeout: (handle) => globalThis.clearTimeout(handle as ReturnType<typeof setTimeout>),
}

/** Deliver a recording to `sink`, one chunk per timer callback, then call `end()`. */
export function replay(recording: Recording, sink: Sink, { clock = realClock, speed = 1 }: ReplayOptions = {}): Playback {
  if (!(speed > 0)) throw new RangeError(`speed must be above 0, got ${speed}`)
  const { chunks } = recording
  const start = clock.now()
  let timer: unknown
  let cancelled = false
  let settle: (result: 'completed' | 'cancelled') => void
  let fail: (error: unknown) => void
  const done = new Promise<'completed' | 'cancelled'>((resolve, reject) => {
    settle = resolve
    fail = reject
  })

  function schedule(index: number): void {
    // Measured from the start, so late timers do not push later chunks back.
    const due = start + (chunks[index]?.at ?? 0) / speed
    timer = clock.setTimeout(() => deliver(index), Math.max(0, due - clock.now()))
  }

  function deliver(index: number): void {
    try {
      const chunk = chunks[index]
      if (chunk) sink.push(chunk.data)
      if (cancelled) return
      if (index + 1 < chunks.length) return schedule(index + 1)
      sink.end()
      settle('completed')
    } catch (error) {
      fail(error)
    }
  }

  schedule(0)
  return {
    done,
    cancel() {
      cancelled = true
      clock.clearTimeout(timer)
      settle('cancelled')
    },
  }
}

export interface ManualClock extends Clock {
  /** Move time on, running every timer that falls due, in order. */
  advance(ms: number): void
  /** Run until no timer is left. */
  runAll(): void
}

/** A clock that moves only when told to, for tests and benchmarks. */
export function createManualClock(): ManualClock {
  let time = 0
  let ids = 0
  const timers = new Map<number, { due: number; callback: () => void }>()

  function runUntil(limit: number): void {
    for (;;) {
      let next: [number, { due: number; callback: () => void }] | undefined
      // Ties go to the timer set first: a Map iterates in insertion order.
      for (const timer of timers) if (timer[1].due <= limit && (!next || timer[1].due < next[1].due)) next = timer
      if (!next) return
      timers.delete(next[0])
      time = next[1].due
      next[1].callback()
    }
  }

  return {
    now: () => time,
    setTimeout(callback, ms) {
      timers.set(++ids, { due: time + Math.max(0, ms), callback })
      return ids
    },
    clearTimeout: (handle) => void timers.delete(handle as number),
    advance(ms) {
      const target = time + ms
      runUntil(target)
      time = target
    },
    runAll: () => runUntil(Infinity),
  }
}
