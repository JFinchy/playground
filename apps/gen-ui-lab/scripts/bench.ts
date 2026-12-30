/**
 * Measures the renderers on a production build.
 *
 *   pnpm --filter gen-ui-lab bench [-- --rounds 8 --throttle 1 --fixtures product-advisor,stress-catalog
 *     --renderers react,vanilla,solid,svelte --port 3610]
 *
 * Each round runs each renderer twice, in a balanced order, in a fresh browser context:
 * once left alone (load, layout shift, long tasks, DOM mutations) and once with keys pressed
 * throughout the stream (latency). They are separate because Chrome does not count a layout
 * shift within 500 ms of input, which would hide most of them.
 */
import { mkdirSync, writeFileSync } from 'node:fs'
import { loadavg, cpus } from 'node:os'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { chromium, type Browser, type Page } from '@playwright/test'
import { build, preview } from 'vite'
import { refusal } from '../src/harnesses'
import { cls, order, percentile, range, verdict, type Shift } from './stats'

const { values: args } = parseArgs({
  args: process.argv.slice(2).filter((arg) => arg !== '--'),
  options: {
    rounds: { type: 'string', default: '8' },
    throttle: { type: 'string', default: '1' },
    fixtures: { type: 'string', default: 'product-advisor,stress-catalog' },
    port: { type: 'string', default: '3610' },
    renderers: { type: 'string', default: 'react,vanilla,solid,svelte' },
  },
})
const rounds = Number(args.rounds)
const throttle = Number(args.throttle)
const fixtures = args.fixtures.split(',')
const port = Number(args.port)
const renderers = args.renderers.split(',')
const refused = refusal(renderers)
if (refused) {
  console.error(refused)
  process.exit(1)
}

type Renderer = string

interface Probe {
  firstControl: number | null
  shifts: Shift[]
  longTasks: { startTime: number; duration: number }[]
  mutations: number
  nodesAdded: number
  /** Event Timing durations of real interactions. Chrome reports none under 16 ms. */
  events: number[]
  /** Key press to the first task after the next frame. */
  frames: number[]
}

/** Runs in the page before anything else. */
function probe(): void {
  const data: Probe = { firstControl: null, shifts: [], longTasks: [], mutations: 0, nodesAdded: 0, events: [], frames: [] }
  Object.assign(window, { probe: data })
  const after = (callback: () => void) => requestAnimationFrame(() => setTimeout(callback))

  let seen = false
  new MutationObserver((records) => {
    const stage = document.getElementById('stage')
    if (!stage) return
    for (const record of records) {
      if (!stage.contains(record.target)) continue
      data.mutations++
      data.nodesAdded += record.addedNodes.length
    }
    if (!seen && stage.querySelector('button:not(:disabled), input, select')) {
      seen = true
      after(() => (data.firstControl = performance.now()))
    }
  }).observe(document, { subtree: true, childList: true, attributes: true, characterData: true })

  const observe = (type: string, take: (entry: PerformanceEntry) => void, more: object = {}) =>
    new PerformanceObserver((list) => list.getEntries().forEach(take)).observe({ type, buffered: true, ...more })
  observe('layout-shift', (entry) => {
    const shift = entry as PerformanceEntry & { value: number; hadRecentInput: boolean }
    if (!shift.hadRecentInput) data.shifts.push({ startTime: shift.startTime, value: shift.value })
  })
  observe('longtask', ({ startTime, duration }) => data.longTasks.push({ startTime, duration }))
  observe(
    'event',
    (entry) => {
      if ((entry as PerformanceEntry & { interactionId: number }).interactionId) data.events.push(entry.duration)
    },
    { durationThreshold: 16 },
  )
  addEventListener('keydown', (event) => after(() => data.frames.push(performance.now() - event.timeStamp)), true)
}

/** Press keys for as long as the stream runs: move a slider, then press a button. */
async function interact(page: Page): Promise<void> {
  const slider = page.locator('#stage input[type=range]').first()
  const button = page.locator('#stage button:not(:disabled)').first()
  const done = () => page.evaluate(() => window.lab!.ui.getSnapshot().status === 'done')
  // Without scrolling, so that both renderers are measured over the same view.
  const focus = (element: Element) => (element as HTMLElement).focus({ preventScroll: true })
  await page.waitForSelector('#stage :is(button:not(:disabled), input[type=range])', { state: 'attached' })

  for (let i = 0; !(await done()); i++) {
    const useSlider = i % 4 !== 3 && (await slider.count()) > 0
    const target = useSlider ? slider : button
    if ((await target.count()) > 0) {
      await target.evaluate(focus)
      await page.keyboard.press(useSlider ? (i % 2 ? 'ArrowLeft' : 'ArrowRight') : 'Enter')
    }
    await page.waitForTimeout(100)
  }
}

async function run(browser: Browser, renderer: Renderer, fixture: string, withInput: boolean) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  try {
    const page = await context.newPage()
    const problems: string[] = []
    page.on('pageerror', (error) => problems.push(error.message))
    await page.addInitScript({ content: `globalThis.__name = (value) => value; (${probe.toString()})()` })
    const cdp = await context.newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: throttle })
    await page.goto(`http://127.0.0.1:${port}/?renderer=${renderer}&fixture=${fixture}&speed=1`)
    await page.waitForFunction(() => window.lab !== undefined)
    // The lab falls back to React for a name it does not know.
    const shown = await page.locator('#status').textContent()
    if (!shown?.startsWith(`${renderer} ·`)) throw new Error(`asked for ${renderer}, the lab shows "${shown}"`)
    if (withInput) await interact(page)
    await page.waitForFunction(() => window.lab!.ui.getSnapshot().status === 'done', undefined, { timeout: 180_000 })
    // Let the last frame and the observers that follow it arrive.
    await page.waitForTimeout(500)

    const data = await page.evaluate(() => {
      const [start] = performance.getEntriesByName('stream-start')
      const [end] = performance.getEntriesByName('stream-end')
      const [control] = performance.getEntriesByName('first-control-data')
      const probe = (window as unknown as { probe: Probe }).probe
      return { ...probe, start: start!.startTime, end: end!.startTime, data: control!.startTime }
    })
    if (problems.length) throw new Error(`${renderer} ${fixture}: ${problems.join('; ')}`)
    return data
  } finally {
    await context.close()
  }
}

const METRICS = {
  'first usable control, from navigation (ms)': 0,
  'first usable control, from its data arriving (ms)': 1,
  'stream duration (ms)': 0,
  CLS: 4,
  'long tasks during stream': 0,
  'blocking time over 50 ms (ms)': 0,
  'DOM mutation records': 0,
  'DOM nodes added': 0,
  'interaction latency, median (ms)': 1,
  'interaction latency, p95 (ms)': 1,
  'INP, worst event (ms, 0 = all under 16)': 0,
  'interactions measured': 0,
} as const
type Metric = keyof typeof METRICS

async function measure(browser: Browser, renderer: Renderer, fixture: string): Promise<Record<Metric, number>> {
  const quiet = await run(browser, renderer, fixture, false)
  const busy = await run(browser, renderer, fixture, true)
  const tasks = quiet.longTasks.filter((task) => task.startTime >= quiet.start)
  return {
    'first usable control, from navigation (ms)': quiet.firstControl!,
    'first usable control, from its data arriving (ms)': quiet.firstControl! - quiet.data,
    'stream duration (ms)': quiet.end - quiet.start,
    CLS: cls(quiet.shifts),
    'long tasks during stream': tasks.length,
    'blocking time over 50 ms (ms)': tasks.reduce((sum, task) => sum + Math.max(0, task.duration - 50), 0),
    'DOM mutation records': quiet.mutations,
    'DOM nodes added': quiet.nodesAdded,
    'interaction latency, median (ms)': percentile(busy.frames, 0.5),
    'interaction latency, p95 (ms)': percentile(busy.frames, 0.95),
    'INP, worst event (ms, 0 = all under 16)': Math.max(0, ...busy.events),
    'interactions measured': busy.frames.length,
  }
}

const root = fileURLToPath(new URL('..', import.meta.url))
await build({ root, logLevel: 'warn' })
const server = await preview({ root, logLevel: 'warn', preview: { port, strictPort: true, host: '127.0.0.1' } })
const browser = await chromium.launch()
const loadBefore = loadavg()[0]!
const results: Record<string, Record<Renderer, Record<Metric, number>[]>> = {}

try {
  for (const fixture of fixtures) {
    const samples: Record<Renderer, Record<Metric, number>[]> = Object.fromEntries(renderers.map((renderer) => [renderer, []]))
    results[fixture] = samples
    for (let round = 0; round < rounds; round++) {
      for (const renderer of order(renderers, round)) samples[renderer]!.push(await measure(browser, renderer, fixture))
      console.error(`${fixture}: round ${round + 1}/${rounds} done`)
    }
  }
} finally {
  await browser.close()
  await server.close()
}

const machine = `${cpus()[0]!.model}, ${cpus().length} cores, load average ${loadBefore.toFixed(1)} at start and ${loadavg()[0]!.toFixed(1)} at end`
const lines = [
  `Measured on ${machine}. Timings depend on what else was running.`,
  `${rounds} rounds, balanced order, CPU throttle ${throttle}x, headless Chromium ${browser.version()}, production build.`,
]
const title = (name: string) => name[0]!.toUpperCase() + name.slice(1)
for (const [fixture, samples] of Object.entries(results)) {
  const columns = renderers.map((renderer) => `${title(renderer)}: median (min–max)`)
  lines.push('', `## ${fixture}`, '', `| Metric | ${columns.join(' | ')} | Verdict |`, `| --- |${' --- |'.repeat(renderers.length + 1)}`)
  for (const [metric, digits] of Object.entries(METRICS) as [Metric, number][]) {
    const values = Object.fromEntries(renderers.map((renderer) => [renderer, samples[renderer]!.map((s) => s[metric])]))
    const shown = renderers.map((renderer) => {
      const { min, median, max } = range(values[renderer]!)
      return `${median.toFixed(digits)} (${min.toFixed(digits)}–${max.toFixed(digits)})`
    })
    // A count of what was measured is context, not a result to rank.
    const call = metric === 'interactions measured' ? '' : verdict(values)
    lines.push(`| ${metric} | ${shown.join(' | ')} | ${call} |`)
  }
}
const report = lines.join('\n') + '\n'
console.log(report)

const out = new URL('../bench-results/', import.meta.url)
mkdirSync(out, { recursive: true })
writeFileSync(new URL(`bench-${throttle}x.md`, out), report)
writeFileSync(new URL(`bench-${throttle}x.json`, out), JSON.stringify({ machine, rounds, throttle, results }, null, 2) + '\n')
