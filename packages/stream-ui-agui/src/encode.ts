/** stream-ui wire text to AG-UI events. */
import { EventType, type ActivityDeltaEvent, type ActivitySnapshotEvent } from '@ag-ui/core'
import { LIMITS } from '@techstore/stream-ui'
import { ACTIVITY_TYPE, type Entry } from './protocol'

/** Start a new delta past this much wire text, to keep each event a modest size. */
const DELTA_CHARS = 1_000_000
/** Deeper than any operation a component accepts. */
const MAX_DEPTH = 16

export interface Encoder {
  /** The snapshot that creates the screen. Send it before anything else from this encoder. */
  open(): ActivitySnapshotEvent
  /** Feed the next piece of the stream, split anywhere. Returns deltas for the lines it completed. */
  push(chunk: string): ActivityDeltaEvent[]
  /** The stream closed: flush an unterminated last line. */
  end(): ActivityDeltaEvent[]
}

/** True when `text` has more than `max` code points, which is how stream-ui counts. */
function exceeds(text: string, max: number): boolean {
  if (text.length <= max) return false
  if (text.length > max * 2) return true
  return Array.from(text).length > max
}

/** Whether a parsed line means the same after more trips through JSON, on any peer. */
function portable(value: unknown, depth = 0): boolean {
  // 1e999 would come out as null, and -0 as 0.
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0)
  if (typeof value !== 'object' || value === null) return true
  return depth < MAX_DEPTH && Object.entries(value).every(([key, child]) => key !== '__proto__' && portable(child, depth + 1))
}

/** The entry for one complete line. */
function toEntry(line: string, first: boolean): Entry {
  if (exceeds(line, LIMITS.line)) return null
  let op: unknown
  try {
    op = JSON.parse(first && line.startsWith('\uFEFF') ? line.slice(1) : line)
  } catch {
    return line
  }
  if (typeof op !== 'object' || op === null || Array.isArray(op) || !portable(op)) return line
  // Rewriting can lengthen a line (1e20 becomes 21 digits), which must not push it over the cap.
  if (line.length > LIMITS.line / 32 && exceeds(JSON.stringify(op), LIMITS.line)) return line
  return op as Record<string, unknown>
}

export function createEncoder(messageId: string): Encoder {
  let buffer = ''
  let discarding = false
  let first = true
  let ended = false

  function finishLine(tail: string): [Entry, number] {
    const line = buffer + tail
    const entry = discarding ? null : toEntry(line, first)
    buffer = ''
    discarding = false
    first = false
    return [entry, entry === null ? 0 : line.length]
  }

  function deltas(lines: [Entry, number][]): ActivityDeltaEvent[] {
    const events: ActivityDeltaEvent[] = []
    let size = Infinity
    for (const [value, length] of lines) {
      if (size + length > DELTA_CHARS) {
        events.push({ type: EventType.ACTIVITY_DELTA, messageId, activityType: ACTIVITY_TYPE, patch: [] })
        size = 0
      }
      events.at(-1)!.patch.push({ op: 'add', path: '/ops/-', value })
      size += length
    }
    return events
  }

  return {
    open: () => ({ type: EventType.ACTIVITY_SNAPSHOT, messageId, activityType: ACTIVITY_TYPE, content: { ops: [] } }),

    push(chunk) {
      if (ended) return []
      const lines: [Entry, number][] = []
      let start = 0
      for (let newline = chunk.indexOf('\n'); newline !== -1; newline = chunk.indexOf('\n', start)) {
        lines.push(finishLine(chunk.slice(start, newline)))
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
      return deltas(lines)
    },

    end() {
      if (ended) return []
      ended = true
      return buffer || discarding ? deltas([finishLine('')]) : []
    },
  }
}
