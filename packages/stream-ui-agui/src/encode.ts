/** stream-ui wire text to AG-UI events. */
import { EventType, type ActivityDeltaEvent, type ActivitySnapshotEvent } from '@ag-ui/core'
import { LIMITS, createLineSplitter, exceeds, type Line } from '@techstore/stream-ui'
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

/** Whether a parsed line means the same after more trips through JSON, on any peer. */
function portable(value: unknown, depth = 0): boolean {
  // 1e999 would come out as null, and -0 as 0.
  if (typeof value === 'number') return Number.isFinite(value) && !Object.is(value, -0)
  if (typeof value !== 'object' || value === null) return true
  return depth < MAX_DEPTH && Object.entries(value).every(([key, child]) => key !== '__proto__' && portable(child, depth + 1))
}

/** The entry for one complete line. */
function toEntry(line: Line): Entry {
  if (line === null) return null
  let op: unknown
  try {
    op = JSON.parse(line)
  } catch {
    // The reader strips one mark from its first line; this one must survive that.
    return line.startsWith('\uFEFF') ? `\uFEFF${line}` : line
  }
  if (typeof op !== 'object' || op === null || Array.isArray(op) || !portable(op)) return line
  // Rewriting can lengthen a line (1e20 becomes 21 digits), which must not push it over the cap.
  if (line.length > LIMITS.line / 32 && exceeds(JSON.stringify(op), LIMITS.line)) return line
  return op as Record<string, unknown>
}

export function createEncoder(messageId: string): Encoder {
  const splitter = createLineSplitter()
  let ended = false

  function deltas(lines: Line[]): ActivityDeltaEvent[] {
    const events: ActivityDeltaEvent[] = []
    let size = Infinity
    for (const line of lines) {
      const value = toEntry(line)
      const length = value === null ? 0 : line!.length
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

    push: (chunk) => (ended ? [] : deltas(splitter.push(chunk))),

    end() {
      if (ended) return []
      ended = true
      return deltas(splitter.end())
    },
  }
}
