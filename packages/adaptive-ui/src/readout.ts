// A debug panel saying which state is applied and why. Fixed to a corner, so it never
// moves the page, and marked data-aui-ignore, so using it is not counted as reading.
import type { Adaptive, Explanation } from './adaptive'
import type { Decision } from './classifier'

const REFRESH_MS = 1_000

const signed = (n: number) => `${n >= 0 ? '+' : '−'}${Math.abs(n).toFixed(2)}`

function lines(decision: Decision): string[] {
  return [
    ...decision.contributions.map((c) =>
      c.value === null
        ? `  ${c.name.padEnd(13)} not observed (neutral)`
        : `  ${c.name.padEnd(13)} ${signed(c.contribution)}  ${c.note}`,
    ),
    ...decision.friction.map((f) => `  friction: ${f.name} (${f.note})`),
  ]
}

export function formatExplanation({ enabled, applied, struggling, last, preview, disclaimer }: Explanation): string {
  if (!enabled) return 'Adaptation is off. Your reading is not observed or stored, and nothing is applied.'
  return [
    `applied: ${applied ?? 'nothing yet'}${struggling ? ' (friction high)' : ''}`,
    '',
    last ? `last navigation: ${last.reason}` : 'last navigation: none yet',
    ...(last ? lines(last) : []),
    '',
    ...(preview
      ? [`this page so far: ${preview.reason}`, ...lines(preview), '  (applies at the next navigation)']
      : []),
    '',
    disclaimer,
  ].join('\n')
}

/** Adds the panel to `parent`. Returns a function that removes it. */
export function mountReadout(adaptive: Adaptive, parent: HTMLElement = document.body): () => void {
  const doc = parent.ownerDocument
  const panel = doc.createElement('aside')
  panel.setAttribute('data-aui-ignore', '')
  panel.setAttribute('data-aui-readout', '')
  panel.style.cssText =
    'position:fixed;right:8px;bottom:8px;z-index:2147483647;max-width:min(34rem,calc(100vw - 16px));' +
    'max-height:60vh;overflow:auto;padding:6px 10px;border-radius:6px;background:#111;color:#eee;' +
    'font:12px/1.5 ui-monospace,monospace'
  const details = doc.createElement('details')
  const summary = doc.createElement('summary')
  summary.textContent = 'Why this layout?'
  summary.style.cursor = 'pointer'
  const text = doc.createElement('pre')
  text.style.cssText = 'margin:6px 0 0;white-space:pre-wrap;font:inherit'
  details.append(summary, text)
  panel.append(details)
  parent.append(panel)

  const refresh = () => {
    if (details.open) text.textContent = formatExplanation(adaptive.explain())
  }
  details.addEventListener('toggle', refresh)
  const timer = setInterval(refresh, REFRESH_MS)
  return () => {
    clearInterval(timer)
    panel.remove()
  }
}
