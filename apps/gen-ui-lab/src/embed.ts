/**
 * A renderer's own harness in a frame, driven by the lab's controls.
 *
 * The frame is on another port, so the two talk by `postMessage`. The harness is told the lab's
 * origin in `?embed=`, hides its own header, and then:
 *
 *   to the lab     { from: 'stream-ui-harness', type: 'state', status, fed, total, diagnostics }
 *                  { from: 'stream-ui-harness', type: 'action', nodeId, action }
 *   from the lab   { type: 'speed', speed }   { type: 'replay' }
 */
import { HARNESSES, type HarnessName } from './harnesses'

export interface State {
  status: string
  /** Chunks delivered, and in the whole recording. */
  fed: number
  total: number
  diagnostics: number
}

interface Listener {
  /** A frame is being made, and has not spoken yet. */
  waiting(): void
  /** The harness does not answer. */
  down(): void
  state(state: State): void
  action(nodeId: string, action: string): void
}

export interface Embedded {
  speed(speed: string): void
  replay(): void
}

const PROBE_EVERY_MS = 1500

/** A `no-cors` fetch resolves if anything is listening on the port and rejects if not. */
const isUp = (url: string) =>
  fetch(url, { mode: 'no-cors', cache: 'no-store' }).then(
    () => true,
    () => false,
  )

export function embed(
  name: HarnessName,
  port: number,
  stage: HTMLElement,
  /** Read when the frame is made, which may be long after the lab is. */
  query: () => Record<string, string>,
  listener: Listener,
): Embedded {
  const { label, what, start } = HARNESSES[name]
  const origin = `http://${location.hostname}:${port}`
  let frame: HTMLIFrameElement | undefined

  addEventListener('message', (event) => {
    if (!frame || event.source !== frame.contentWindow || event.origin !== origin) return
    const data = event.data as Record<string, unknown> | null
    if (data?.from !== 'stream-ui-harness') return
    const { type, status, fed, total, diagnostics, nodeId, action } = data
    if (type === 'state') listener.state({ status: String(status), fed: Number(fed), total: Number(total), diagnostics: Number(diagnostics) })
    else if (type === 'action') listener.action(String(nodeId), String(action))
  })

  function sayDown(): void {
    const paragraph = (...content: (string | Node)[]) => {
      const p = document.createElement('p')
      p.append(...content)
      return p
    }
    const command = document.createElement('code')
    command.textContent = start
    const panel = document.createElement('div')
    panel.className = 'harness-down'
    panel.append(
      paragraph(`The ${label} renderer’s harness is not running on port ${port}. It is ${what}. Start it with:`),
      paragraph(command),
      paragraph('This page shows it as soon as it answers.'),
    )
    stage.replaceChildren(panel)
    listener.down()
  }

  let saidDown = false
  async function connect(): Promise<void> {
    if (!(await isUp(origin))) {
      if (!saidDown) sayDown()
      saidDown = true
      setTimeout(() => void connect(), PROBE_EVERY_MS)
      return
    }
    frame = document.createElement('iframe')
    frame.title = `${label} renderer`
    frame.src = `${origin}/?${new URLSearchParams({ embed: location.origin, ...query() })}`
    stage.replaceChildren(frame)
    listener.waiting()
  }
  void connect()

  const send = (message: object) => frame?.contentWindow?.postMessage(message, origin)
  return {
    speed: (speed) => send({ type: 'speed', speed }),
    replay: () => send({ type: 'replay' }),
  }
}
