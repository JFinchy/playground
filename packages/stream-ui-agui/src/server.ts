/** Replay recorded fixtures as AG-UI runs over HTTP + SSE. No model is involved. */
import { readFileSync } from 'node:fs'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { createRequire } from 'node:module'
import type { AddressInfo } from 'node:net'
import { EventType, PROTOCOL_VERSION, type AGUIEvent, type RunAgentInput } from '@ag-ui/core'
import { RunAgentInputSchema } from '@ag-ui/core/schemas'
import { EventEncoder } from '@ag-ui/encoder'
import { FORMAT_VERSION, replay, type Clock, type Playback, type Recording } from '@techstore/stream-ui'
import { createEncoder } from './encode'
import { readInteraction, type AgUiInteraction } from './protocol'

export const FIXTURES = ['product-advisor', 'sales-dashboard', 'messy', 'stress-catalog']
const MAX_BODY = 1_000_000

export type RunEnd = 'success' | 'cancelled' | 'disconnected' | 'error'

export interface AgUiServerOptions {
  port?: number
  host?: string
  /** Replay speed when the request does not say: 2 is twice as fast, `Infinity` leaves no gaps. */
  speed?: number
  clock?: Clock
  onInteraction?: (interaction: AgUiInteraction, input: RunAgentInput) => void
  onRunEnd?: (runId: string, how: RunEnd) => void
}

export interface AgUiServer {
  readonly url: string
  readonly port: number
  /** Stop a run on purpose. False if there is no such run in progress. */
  cancel(runId: string): boolean
  /** Cancel every run in progress and stop listening. */
  close(): Promise<void>
}

interface ActiveRun {
  readonly runId: string
  cancel(): void
}

const resolve = createRequire(import.meta.url).resolve
const recordingOf = (name: string) =>
  JSON.parse(readFileSync(resolve(`@techstore/stream-ui/fixtures/${name}.json`), 'utf8')) as Recording

function refuse(response: ServerResponse, status: number, error: string): void {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify({ error }))
}

/** The body, or undefined if it is over the cap. It is read to the end either way. */
async function bodyOf(request: IncomingMessage): Promise<string | undefined> {
  const parts: Buffer[] = []
  let size = 0
  for await (const part of request as AsyncIterable<Buffer>) {
    size += part.length
    if (size <= MAX_BODY) parts.push(part)
  }
  return size <= MAX_BODY ? Buffer.concat(parts).toString('utf8') : undefined
}

/** What answers an interaction: a line on the same screen, so that the round trip can be seen. */
function replyTo(interaction: AgUiInteraction): string {
  const what =
    interaction.type === 'change' ? `${interaction.nodeId} = ${interaction.value}` : `${interaction.action} from ${interaction.nodeId}`
  const { screenId } = interaction
  const ops = [
    ...(screenId ? [{ op: 'screen', v: FORMAT_VERSION, id: screenId }] : []),
    { op: 'add', id: 'reply', type: 'text', props: { variant: 'caption', text: `Received: ${what}` } },
  ]
  return ops.map((op) => JSON.stringify(op) + '\n').join('')
}

export async function createAgUiServer({
  port = 3800,
  host = '127.0.0.1',
  speed: defaultSpeed = 1,
  clock,
  onInteraction,
  onRunEnd,
}: AgUiServerOptions = {}): Promise<AgUiServer> {
  const active = new Set<ActiveRun>()

  function stream(response: ServerResponse, input: RunAgentInput, play: Recording | AgUiInteraction, speed: number): void {
    const { threadId, runId } = input
    const sse = new EventEncoder()
    const send = (event: AGUIEvent) => void response.write(sse.encodeSSE(event))
    // A reply writes into the screen the user was looking at.
    const screen = createEncoder('chunks' in play ? `ui-${runId}` : play.surfaceId)
    let playback: Playback | undefined

    /** Close the run once: with a terminal event, unless there is no one left to read it. */
    function finish(how: RunEnd, terminal?: AGUIEvent): void {
      if (!active.delete(run)) return
      playback?.cancel()
      if (terminal) {
        send(terminal)
        response.end()
      }
      onRunEnd?.(runId, how)
    }
    const succeed = () => finish('success', { type: EventType.RUN_FINISHED, threadId, runId, outcome: { type: 'success' } })
    const run: ActiveRun = {
      runId,
      cancel: () => finish('cancelled', { type: EventType.RUN_FINISHED, threadId, runId, outcome: { type: 'cancelled' } }),
    }

    // `connection: close` lets close() finish as soon as the last run is flushed.
    response.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache', connection: 'close' })
    response.on('close', () => finish('disconnected'))
    active.add(run)
    send({ type: EventType.RUN_STARTED, threadId, runId, protocolVersion: PROTOCOL_VERSION })
    // `replace: false` leaves a screen the client already has as it is.
    send({ ...screen.open(), ...(!('chunks' in play) && { replace: false }) })

    const sink = {
      push: (chunk: string) => screen.push(chunk).forEach(send),
      end: () => screen.end().forEach(send),
    }
    if ('chunks' in play) {
      playback = replay(play, sink, { speed, clock })
      playback.done.then(
        (result) => void (result === 'completed' && succeed()),
        (error: unknown) => finish('error', { type: EventType.RUN_ERROR, message: String(error) }),
      )
    } else {
      sink.push(replyTo(play))
      sink.end()
      succeed()
    }
  }

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const url = new URL(request.url ?? '/', 'http://localhost')
    const name = /^\/fixtures\/([a-z-]+)$/.exec(url.pathname)?.[1]
    if (!name || !FIXTURES.includes(name)) return refuse(response, 404, 'no such fixture')
    if (request.method !== 'POST') return refuse(response, 405, 'POST a RunAgentInput')
    // Requiring JSON keeps other web pages from posting here without a CORS preflight.
    if (!request.headers['content-type']?.startsWith('application/json')) return refuse(response, 415, 'expected application/json')

    const body = await bodyOf(request)
    if (body === undefined) return refuse(response, 413, 'run input is too large')
    let input: RunAgentInput
    let interaction: AgUiInteraction | undefined
    try {
      input = RunAgentInputSchema.parse(JSON.parse(body)) as RunAgentInput
      interaction = readInteraction(input.forwardedProps)
    } catch (error) {
      return refuse(response, 400, error instanceof Error ? error.message : 'bad run input')
    }
    const speed = Number(url.searchParams.get('speed') ?? defaultSpeed)
    if (!(speed > 0)) return refuse(response, 400, 'speed must be above 0')

    if (response.destroyed) return // The caller left while we were reading.
    if (interaction) onInteraction?.(interaction, input)
    stream(response, input, interaction ?? recordingOf(name), speed)
  }

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      console.error('agui server:', error)
      if (response.headersSent) response.destroy()
      else refuse(response, 500, 'internal error')
    })
  })
  await new Promise<void>((done, fail) => {
    server.once('error', fail)
    server.listen(port, host, () => {
      server.off('error', fail)
      done()
    })
  })
  const bound = (server.address() as AddressInfo).port

  return {
    url: `http://${host}:${bound}`,
    port: bound,
    cancel(runId) {
      const found = [...active].filter((run) => run.runId === runId)
      for (const run of found) run.cancel()
      return found.length > 0
    },
    close() {
      for (const run of [...active]) run.cancel()
      return new Promise((done) => {
        // A reader that has stopped reading must not hold the server open.
        const force = setTimeout(() => server.closeAllConnections(), 1000)
        server.close(() => {
          clearTimeout(force)
          done()
        })
        server.closeIdleConnections()
      })
    },
  }
}
