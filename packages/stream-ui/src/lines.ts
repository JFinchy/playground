/**
 * The framing rules: split on `\n`, drop a byte order mark before the first line, and keep no
 * line over the cap. Shared by the store and by transport adapters, so that they cannot drift.
 */
import { LIMITS, exceeds } from './schema'

/** One wire line without its `\n`, or null for a line over the cap, which was not kept. */
export type Line = string | null

export interface LineSplitter {
  /** Feed text split anywhere. Returns the lines it completed. */
  push(chunk: string): Line[]
  /** The stream closed: the unterminated last line, if there is one. */
  end(): Line[]
}

/** One splitter reads one stream. */
export function createLineSplitter(): LineSplitter {
  let buffer = ''
  let discarding = false
  let first = true

  function finish(tail: string): Line {
    let line = buffer + tail
    if (first && line.startsWith('\uFEFF')) line = line.slice(1)
    const over = discarding || exceeds(line, LIMITS.line)
    buffer = ''
    discarding = false
    first = false
    return over ? null : line
  }

  return {
    push(chunk) {
      const lines: Line[] = []
      let start = 0
      for (let newline = chunk.indexOf('\n'); newline !== -1; newline = chunk.indexOf('\n', start)) {
        lines.push(finish(chunk.slice(start, newline)))
        start = newline + 1
      }
      if (!discarding) {
        buffer += chunk.slice(start)
        // Certainly too long, whatever follows: stop holding it.
        if (buffer.length > LIMITS.line * 2) {
          discarding = true
          buffer = ''
        }
      }
      return lines
    },
    end: () => (buffer || discarding ? [finish('')] : []),
  }
}
