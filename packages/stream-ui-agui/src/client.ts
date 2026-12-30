/** Consume a run with the reference AG-UI client, and send interactions back. */
import { HttpAgent, type HttpAgentFetchFn } from '@ag-ui/client'
import { EventType } from '@ag-ui/core'
import type { StreamUi, UiNode } from '@techstore/stream-ui'
import { createReceiver, type Receiver, type ReceiverOptions } from './decode'
import { ACTIVITY_TYPE, FORWARDED_KEY, type ControlValue, type Interaction } from './protocol'

/**
 * How a run ended. `aborted` is our own doing, `truncated` is a stream that stopped with
 * no terminal event; after either, and after `cancelled`, the screen is still `streaming`.
 */
export type Outcome = 'success' | 'cancelled' | 'interrupt' | 'aborted' | 'truncated' | 'error'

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
   * The user changed a slider or select (give `value`), or pressed a button. The change is
   * applied to the store and sent as a new run. Throws if the screen does not allow it.
   */
  interact(surfaceId: string, nodeId: string, value?: ControlValue): RunHandle
}

export interface ClientOptions extends ReceiverOptions {
  url: string
  threadId?: string
  fetch?: HttpAgentFetchFn
}

function controls(node: UiNode, into: [string, ControlValue][] = []): [string, ControlValue][] {
  if (node.type === 'slider' || node.type === 'select') into.push([node.id, node.value])
  for (const child of node.children) controls(child, into)
  return into
}

/** Check the interaction against the screen, apply it, and say what to send. */
function interactionOn(ui: StreamUi, surfaceId: string, nodeId: string, value: ControlValue | undefined): Interaction {
  const node = ui.getNode(nodeId)
  if (!node) throw new Error(`no node "${nodeId}" on "${surfaceId}"`)
  switch (node.type) {
    case 'slider':
      if (typeof value !== 'number' || !Number.isFinite(value)) throw new Error(`slider "${nodeId}" needs a number`)
      break
    case 'select':
      if (typeof value !== 'string' || (value !== '' && !node.props.options.some((option) => option.value === value))) {
        throw new Error(`"${String(value)}" is not an option of select "${nodeId}"`)
      }
      break
    case 'button':
    case 'product':
      if (node.type === 'button' && node.props.disabled) throw new Error(`button "${nodeId}" is disabled`)
      return { type: 'action', surfaceId, nodeId, action: node.props.action, values: Object.fromEntries(controls(ui.getSnapshot().root)) }
    default:
      throw new Error(`a ${node.type} cannot be interacted with`)
  }
  ui.setValue(nodeId, value)
  // What the control shows now: a slider value is clamped into its range.
  return { type: 'change', surfaceId, nodeId, value: (ui.getNode(nodeId) as typeof node).value }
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
        if (rejected) return { outcome: 'error', message: failure!.message, surfaceIds }
        if (terminal) return { ...terminal, surfaceIds }
        return { outcome: aborted ? 'aborted' : 'truncated', surfaceIds }
      })

    return { runId, done, abort: () => abortController.abort() }
  }

  return {
    receiver,
    run: () => start({}),
    interact(surfaceId, nodeId, value) {
      const ui = receiver.surfaces.get(surfaceId)
      if (!ui) throw new Error(`no surface "${surfaceId}"`)
      return start({ [FORWARDED_KEY]: { interaction: interactionOn(ui, surfaceId, nodeId, value) } })
    },
  }
}
