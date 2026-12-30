/**
 * Replays a recorded stream into one renderer.
 *
 *   ?renderer=react|vanilla|solid|svelte  ?fixture=<name>  ?speed=0.25|…|max  ?autoplay=0
 */
import { createStreamUi, replay, type Playback, type Recording, type StreamUi } from '@techstore/stream-ui'
import '@techstore/stream-ui/styles.css'
import './lab.css'

type Mount = (container: Element, ui: StreamUi) => () => void

// Loaded on demand, so that each renderer's page carries only its own code.
const renderers: Record<string, () => Promise<{ mountStreamUi: Mount }>> = {
  react: () => import('@techstore/stream-ui-react'),
  vanilla: () => import('@techstore/stream-ui-vanilla'),
  solid: () => import('@techstore/stream-ui-solid'),
  svelte: () => import('@techstore/stream-ui-svelte'),
}

const fixtures: Record<string, () => Promise<{ default: Recording }>> = {
  'product-advisor': () => import('@techstore/stream-ui/fixtures/product-advisor.json'),
  'sales-dashboard': () => import('@techstore/stream-ui/fixtures/sales-dashboard.json'),
  messy: () => import('@techstore/stream-ui/fixtures/messy.json'),
  'stress-catalog': () => import('@techstore/stream-ui/fixtures/stress-catalog.json'),
}

/** The actions this host knows. Anything else is shown, never performed. */
const KNOWN_ACTIONS = new Set(['add-to-cart', 'add-bundle', 'save', 'draft-po'])

const CONTROLS = new Set(['button', 'slider', 'select', 'product'])

/** For the tests and the bench, which drive the stream by hand. */
export interface Lab {
  ui: StreamUi
  /** Chunks of the recording not yet delivered. */
  remaining(): number
  /** Deliver the next `count` chunks now. */
  feed(count: number): void
  /** Deliver everything left and close the stream. */
  finish(): void
  /** Start timed delivery of what is left, as autoplay does. */
  play(): void
  actions: { id: string; action: string }[]
}

declare global {
  interface Window {
    lab?: Lab
  }
}

const element = <T extends HTMLElement>(id: string) => document.getElementById(id) as T

async function start(): Promise<void> {
  const params = new URLSearchParams(location.search)
  const pick = <T>(table: Record<string, T>, name: string, fallback: string) =>
    Object.hasOwn(table, params.get(name) ?? '') ? params.get(name)! : fallback
  const rendererName = pick(renderers, 'renderer', 'react')
  const fixtureName = pick(fixtures, 'fixture', 'product-advisor')

  const link = (changes: Record<string, string>) => `?${new URLSearchParams({ ...Object.fromEntries(params), ...changes })}`
  for (const anchor of document.querySelectorAll<HTMLAnchorElement>('#renderers a')) {
    anchor.href = link({ renderer: anchor.dataset.renderer! })
    if (anchor.dataset.renderer === rendererName) anchor.setAttribute('aria-current', 'page')
  }

  const fixtureSelect = element<HTMLSelectElement>('fixture')
  fixtureSelect.append(...Object.keys(fixtures).map((name) => new Option(name, name, false, name === fixtureName)))
  fixtureSelect.addEventListener('change', () => location.assign(link({ fixture: fixtureSelect.value })))

  const speedSelect = element<HTMLSelectElement>('speed')
  speedSelect.value = params.get('speed') ?? '1'
  if (!speedSelect.value) speedSelect.value = '1'
  const speed = () => (speedSelect.value === 'max' ? Infinity : Number(speedSelect.value))

  const [{ mountStreamUi }, { default: recording }] = await Promise.all([renderers[rendererName]!(), fixtures[fixtureName]!()])
  const { chunks } = recording

  let ui: StreamUi
  let unmount = () => {}
  let playback: Playback | undefined
  let next = 0
  /** Where in the recording the stream has got to, in recorded milliseconds. */
  let position = 0

  const status = () => {
    const { status, diagnostics } = ui.getSnapshot()
    element('status').textContent = `${rendererName} · ${status} · ${next}/${chunks.length} chunks · ${diagnostics.length} diagnostics`
  }

  /** The stream as `replay` sees it: counts what has arrived. */
  const sink = {
    push(chunk: string) {
      position = chunks[next]!.at
      next++
      ui.push(chunk)
      status()
    },
    end() {
      ui.end()
      performance.mark('stream-end')
      status()
    },
  }

  const lab: Lab = {
    ui: undefined as unknown as StreamUi,
    actions: [],
    remaining: () => chunks.length - next,
    feed(count) {
      for (let i = 0; i < count && next < chunks.length; i++) sink.push(chunks[next]!.data)
    },
    finish() {
      playback?.cancel()
      lab.feed(chunks.length)
      sink.end()
    },
    play() {
      playback?.cancel()
      playback = undefined
      if (ui.getSnapshot().status !== 'streaming') return
      if (next >= chunks.length) return sink.end()
      // What is left, timed from where the stream is now: a change of speed does not restart it.
      const rest = chunks.slice(next).map(({ at, data }) => ({ at: at - position, data }))
      if (next === 0) performance.mark('stream-start')
      playback = replay({ ...recording, chunks: rest }, sink, { speed: speed() })
    },
  }

  function reset(): void {
    playback?.cancel()
    playback = undefined
    unmount()
    ui = lab.ui = createStreamUi()
    // Subscribed before the renderer, so the bench can time a control from its data to its paint.
    const stop = ui.subscribe(({ added }) => {
      if (!added.some((id) => CONTROLS.has(ui.getNode(id)?.type ?? ''))) return
      performance.mark('first-control-data')
      stop()
    })
    next = position = 0
    lab.actions.length = 0
    element('action').textContent = ''
    ui.onInteraction((interaction) => {
      if (interaction.type !== 'action') return
      const { nodeId: id, action } = interaction
      lab.actions.push({ id, action })
      const known = KNOWN_ACTIONS.has(action) ? '' : ' (unknown to this host, nothing done)'
      element('action').textContent = `Action: ${action || '(none)'} from ${id}${known}`
    })
    unmount = mountStreamUi(element('stage'), ui)
    status()
  }

  speedSelect.addEventListener('change', () => {
    history.replaceState(null, '', link({ speed: speedSelect.value }))
    if (playback) lab.play()
  })
  element('replay').addEventListener('click', () => {
    reset()
    lab.play()
  })

  reset()
  window.lab = lab
  if (params.get('autoplay') !== '0') lab.play()
}

void start()
