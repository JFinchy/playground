/** AG-UI events back to stream-ui wire text, and from there to stream-ui stores. */
import { EventType, type AGUIEvent } from '@ag-ui/core'
import { LIMITS, createStreamUi, type StreamUi } from '@techstore/stream-ui'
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

  /** Bring a screen in line with a snapshot. False if the snapshot asked to be left out. */
  function snapshot(surfaceId: string, lines: string[], replace: boolean): boolean {
    const ui = surfaces.get(surfaceId)
    const done = applied.get(surfaceId)
    if (ui && done) {
      if (!replace) return false
      const extended = done.length <= lines.length && done.every((line, i) => line === lines[i])
      // A finished store takes no more input, so growing it also means starting again.
      if (extended && (lines.length === done.length || ui.getSnapshot().status === 'streaming')) {
        apply(surfaceId, ui, lines.slice(done.length))
        return true
      }
    }
    apply(surfaceId, create(surfaceId), lines)
    return true
  }

  return {
    surfaces,
    warnings,
    openRun() {
      const surfaceIds = new Set<string>()
      /** Screens to end if the run now open succeeds. */
      const open = new Set<string>()
      const wrote = (surfaceId: string) => {
        surfaceIds.add(surfaceId)
        open.add(surfaceId)
      }

      return {
        surfaceIds,
        handle(event) {
          switch (event.type) {
            case EventType.ACTIVITY_SNAPSHOT: {
              if (event.activityType !== ACTIVITY_TYPE) return
              const ops = (event.content as { ops?: unknown }).ops
              if (!Array.isArray(ops)) return void warnings.push(`snapshot of "${event.messageId}" has no ops array`)
              if (snapshot(event.messageId, ops.map(toLine), event.replace !== false)) wrote(event.messageId)
              return
            }
            case EventType.ACTIVITY_DELTA: {
              if (event.activityType !== ACTIVITY_TYPE) return
              const ui = surfaces.get(event.messageId)
              if (!ui) return void warnings.push(`delta for "${event.messageId}", which has no snapshot`)
              if (!event.patch.every((patch) => patch.op === 'add' && patch.path === '/ops/-')) {
                return void warnings.push(`delta for "${event.messageId}" does more than append operations`)
              }
              apply(event.messageId, ui, event.patch.map((patch) => toLine((patch as { value: unknown }).value)))
              return wrote(event.messageId)
            }
            case EventType.RUN_STARTED:
              return open.clear()
            case EventType.RUN_FINISHED:
              // Only a completed run means the screen is complete.
              if (!event.outcome || event.outcome.type === 'success') for (const id of open) surfaces.get(id)!.end()
              return open.clear()
            case EventType.RUN_ERROR:
              return open.clear()
          }
        },
      }
    },
  }
}
