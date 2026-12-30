/** AG-UI events back to stream-ui wire text, and from there to stream-ui stores. */
import { EventType, type AGUIEvent } from '@ag-ui/core'
import { LIMITS, createStreamUi, type EndStatus, type StreamUi } from '@techstore/stream-ui'
import { ACTIVITY_TYPE, type Entry } from './protocol'

function toLine(entry: unknown): string {
  if (typeof entry === 'string') return entry
  // A line the producer refused to keep: any line over the cap earns the same diagnostic.
  if (entry === null) return 'x'.repeat(LIMITS.line + 1)
  return JSON.stringify(entry)
}

const terminated = (lines: string[]) => lines.map((line) => line + '\n').join('')

/** The wire text that the entries of an activity stand for. */
export const toWire = (entries: readonly Entry[]): string => terminated(entries.map(toLine))

export interface ReceiverRun {
  /** The screens this run has written to, in order of appearance. */
  readonly surfaceIds: ReadonlySet<string>
  handle(event: AGUIEvent): void
  /** The transport stopped. Needed only when no terminal event was handled. */
  close(status: EndStatus): void
}

export interface Receiver {
  /** One stream-ui store per screen, by activity `messageId`. */
  readonly surfaces: ReadonlyMap<string, StreamUi>
  /** Events that named our activity type but could not be applied. */
  readonly warnings: readonly string[]
  /** Runs can overlap, and each closes only what it wrote. */
  openRun(): ReceiverRun
}

export interface ReceiverOptions {
  /** A store was created: the place to subscribe. Called again if a snapshot replaces it. */
  onSurface?: (surfaceId: string, ui: StreamUi) => void
}

export function createReceiver({ onSurface }: ReceiverOptions = {}): Receiver {
  const surfaces = new Map<string, StreamUi>()
  /** The lines already applied to each screen, to tell a restated snapshot from a new one. */
  const applied = new Map<string, string[]>()
  const warnings: string[] = []
  /** The screens being written: by how many runs, and the first way one of them fell short. */
  const writing = new Map<string, { runs: number; status: EndStatus }>()

  function create(surfaceId: string): StreamUi {
    const ui = createStreamUi()
    surfaces.set(surfaceId, ui)
    applied.set(surfaceId, [])
    onSurface?.(surfaceId, ui)
    return ui
  }

  /** One push per event, so that subscribers hear of a chunk once. */
  function apply(surfaceId: string, ui: StreamUi, lines: string[]): void {
    const done = applied.get(surfaceId)!
    for (const line of lines) done.push(line)
    ui.push(terminated(lines))
  }

  return {
    surfaces,
    warnings,
    openRun() {
      const surfaceIds = new Set<string>()
      /** Screens this run is writing and has not closed. */
      const open = new Set<string>()

      /** Called before a run first writes to a screen, which may have ended: a reply continues it. */
      function join(surfaceId: string, ui: StreamUi): void {
        surfaceIds.add(surfaceId)
        if (open.has(surfaceId)) return
        open.add(surfaceId)
        const state = writing.get(surfaceId) ?? { runs: 0, status: 'done' as const }
        writing.set(surfaceId, state)
        // Only the first writer reopens: another run must not revive a screen that was refused.
        if (state.runs++ === 0) ui.reopen()
      }

      /** A screen ends when the last run writing to it does. */
      function close(status: EndStatus): void {
        for (const surfaceId of open) {
          const state = writing.get(surfaceId)!
          if (state.status === 'done') state.status = status
          if (--state.runs > 0) continue
          writing.delete(surfaceId)
          surfaces.get(surfaceId)!.end(state.status)
        }
        open.clear()
      }

      function append(surfaceId: string, ui: StreamUi, lines: string[]): void {
        join(surfaceId, ui)
        apply(surfaceId, ui, lines)
      }

      /** Bring a screen in line with a snapshot, unless the snapshot asks to be left out. */
      function snapshot(surfaceId: string, lines: string[], replace: boolean): void {
        const ui = surfaces.get(surfaceId)
        const done = applied.get(surfaceId)
        if (ui && done) {
          if (!replace) return
          if (done.length <= lines.length && done.every((line, i) => line === lines[i])) {
            // Restating what a finished screen already holds is not writing to it.
            if (lines.length > done.length || ui.getSnapshot().status === 'streaming') append(surfaceId, ui, lines.slice(done.length))
            return
          }
        }
        append(surfaceId, create(surfaceId), lines)
      }

      return {
        surfaceIds,
        close,
        handle(event) {
          switch (event.type) {
            case EventType.ACTIVITY_SNAPSHOT: {
              if (event.activityType !== ACTIVITY_TYPE) return
              const ops = (event.content as { ops?: unknown }).ops
              if (!Array.isArray(ops)) return void warnings.push(`snapshot of "${event.messageId}" has no ops array`)
              return snapshot(event.messageId, ops.map(toLine), event.replace !== false)
            }
            case EventType.ACTIVITY_DELTA: {
              if (event.activityType !== ACTIVITY_TYPE) return
              const ui = surfaces.get(event.messageId)
              if (!ui) return void warnings.push(`delta for "${event.messageId}", which has no snapshot`)
              if (!event.patch.every((patch) => patch.op === 'add' && patch.path === '/ops/-')) {
                return void warnings.push(`delta for "${event.messageId}" does more than append operations`)
              }
              return append(event.messageId, ui, event.patch.map((patch) => toLine((patch as { value: unknown }).value)))
            }
            case EventType.RUN_FINISHED:
              // An interrupted run is waiting for the user: what it drew is all there is for now.
              return close(event.outcome?.type === 'cancelled' ? 'cancelled' : 'done')
            case EventType.RUN_ERROR:
              return close('failed')
          }
        },
      }
    },
  }
}
