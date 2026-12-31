/** Consume a run with the reference AG-UI client, and send interactions back. */
import { HttpAgent, type HttpAgentFetchFn } from '@ag-ui/client'
import { EventType } from '@ag-ui/core'
import type { EndStatus, Interaction } from '@techstore/stream-ui'
import { createReceiver, type Receiver, type ReceiverOptions } from './decode'
import { ACTIVITY_TYPE, FORWARDED_KEY, type AgUiInteraction } from './protocol'

/** How a run ended. `aborted` is our own doing, `truncated` is a stream that stopped with no terminal event. */
export type Outcome = 'success' | 'cancelled' | 'interrupt' | 'aborted' | 'truncated' | 'error'

/** The status a run leaves on the screens it was writing. */
const STATUS: Record<Outcome, EndStatus> = {
  success: 'done',
  interrupt: 'done',
  cancelled: 'cancelled',
  aborted: 'cancelled',
  truncated: 'truncated',
  error: 'failed',
}

export interface RunResult {
  readonly outcome: Outcome
  /** The screens the run wrote to. */
  readonly surfaceIds: readonly string[]
  /** Why, when the outcome is `error`. */
  readonly message?: string
}

export interface RunHandle {
  readonly runId: string
  /** Never rejects: failures are outcomes. */
  readonly done: Promise<RunResult>
  abort(): void
}

export interface Client {
  readonly receiver: Receiver
  run(): RunHandle
  /**
   * Send what a screen's store reported through `onInteraction`, as a new run. The reply updates
   * that screen. Throws if the client has no such screen.
   */
  send(surfaceId: string, interaction: Interaction): RunHandle
}

export interface ClientOptions extends ReceiverOptions {
  url: string
  threadId?: string
  fetch?: HttpAgentFetchFn
}

export function createClient({ url, threadId = crypto.randomUUID(), fetch, onSurface }: ClientOptions): Client {
  const receiver = createReceiver({ onSurface })

  function start(forwardedProps: Record<string, unknown>): RunHandle {
    // One agent a run: an interaction may be sent while the screen is still streaming.
    const agent = new HttpAgent({ url, threadId, fetch })
    const abortController = new AbortController()
    const run = receiver.openRun()
    const runId = crypto.randomUUID()
    let started = false
    let terminal: { outcome: Outcome; message?: string } | undefined
    let failure: Error | undefined

    const done = agent
      .runAgent(
        { runId, forwardedProps, abortController },
        {
          onEvent({ event }) {
            // The client reports our own abort as a RUN_ERROR that no server sent.
            if (abortController.signal.aborted && event.type === EventType.RUN_ERROR) return
            run.handle(event as Parameters<typeof run.handle>[0])
            if (event.type === EventType.RUN_STARTED) started = true
            else if (event.type === EventType.RUN_FINISHED) terminal = { outcome: (event.outcome as { type: Outcome } | undefined)?.type ?? 'success' }
            else if (event.type === EventType.RUN_ERROR) terminal = { outcome: 'error', message: String(event.message) }
          },
          // Without this the agent also patches its own copy of the activity, cloning it for every
          // delta: quadratic, and seconds on a large screen. The receiver already holds the state.
          onActivityDeltaEvent: ({ event }) => (event.activityType === ACTIVITY_TYPE ? { stopPropagation: true } : undefined),
        },
      )
      .catch((error: Error) => void (failure = error))
      .then((): RunResult => {
        const surfaceIds = [...run.surfaceIds]
        const aborted = abortController.signal.aborted
        // A connection that breaks throws a TypeError. Anything else is a refused request or a stream
        // that breaks the protocol, which fails the run even after it reported success.
        const rejected = failure && !aborted && (!(failure instanceof TypeError) || !started)
        const result: RunResult = rejected
          ? { outcome: 'error', message: failure!.message, surfaceIds }
          : { ...(terminal ?? { outcome: aborted ? 'aborted' : 'truncated' }), surfaceIds }
        // Does nothing if a terminal event already closed the run.
        run.close(STATUS[result.outcome])
        return result
      })

    return { runId, done, abort: () => abortController.abort() }
  }

  return {
    receiver,
    run: () => start({}),
    send(surfaceId, interaction) {
      if (!receiver.surfaces.has(surfaceId)) throw new Error(`no surface "${surfaceId}"`)
      const sent: AgUiInteraction = { ...interaction, surfaceId }
      return start({ [FORWARDED_KEY]: { interaction: sent } })
    },
  }
}
