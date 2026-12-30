// Three states with hysteresis, plus friction. A small linear model whose weights and
// thresholds were chosen by hand. No accuracy has been measured.
import type { Extraction, FrictionName, SignalName } from './signals'

export type { Extraction }

export type AdaptiveState = 'compact' | 'balanced' | 'detailed'

export type ClassifierState = {
  state: AdaptiveState
  /** Running evidence: positive leans detailed, negative leans compact. */
  belief: number
  friction: number
  struggling: boolean
}

export const INITIAL: ClassifierState = { state: 'balanced', belief: 0, friction: 0, struggling: false }

export const DISCLAIMER = 'Weights and thresholds are hand-tuned. No accuracy has been measured.'

export const WEIGHTS: Record<SignalName, number> = {
  readingDepth: 1.2,
  expansion: 0.8,
  quickAction: 0.8,
  scrollPace: 0.6,
  selection: 0.6,
  rereading: 0.5,
  pointerPace: 0.3,
}

export const FRICTION_WEIGHTS: Record<FrictionName, number> = {
  rageClicks: 0.6,
  scrollThrash: 0.4,
  editChurn: 0.4,
}

export const THRESHOLDS = {
  /** |belief| needed to leave balanced. */
  enter: 1,
  /** |belief| needed to stay out of balanced. */
  exit: 0.4,
  /** How much of the previous belief and friction carries to the next page. */
  decay: 0.5,
  maxBelief: 2,
  strugglingEnter: 0.5,
  strugglingExit: 0.25,
}

export type Contribution = {
  name: SignalName
  /** Null when the signal was not observed. */
  value: number | null
  confidence: number
  weight: number
  contribution: number
  note: string
}

export type Decision = {
  previous: ClassifierState
  next: ClassifierState
  /** Sum of the contributions on this page. */
  evidence: number
  contributions: Contribution[]
  friction: Extraction['friction']
  reason: string
}

export function classify(previous: ClassifierState, extraction: Extraction): Decision {
  const contributions = (Object.keys(WEIGHTS) as SignalName[]).map((name): Contribution => {
    const signal = extraction.signals[name]
    const weight = WEIGHTS[name]
    return signal
      ? { name, weight, ...signal, contribution: weight * signal.value * signal.confidence }
      : { name, weight, value: null, confidence: 0, contribution: 0, note: 'not observed' }
  })
  const evidence = contributions.reduce((sum, c) => sum + c.contribution, 0)
  const { friction } = extraction
  const decision = { previous, evidence, contributions, friction }

  if (!extraction.observed) return { ...decision, next: previous, reason: 'nothing observed, so nothing changed' }

  const { decay, maxBelief, enter, exit, strugglingEnter, strugglingExit } = THRESHOLDS
  // With no signals at all, belief is left alone instead of fading towards balanced.
  const belief = contributions.some((c) => c.value !== null)
    ? Math.max(-maxBelief, Math.min(maxBelief, previous.belief * decay + evidence))
    : previous.belief

  const score = friction.reduce((sum, f) => sum + FRICTION_WEIGHTS[f.name], 0)
  const level = Math.min(1, previous.friction * decay + score)
  const struggling = level >= (previous.struggling ? strugglingExit : strugglingEnter)

  // One step at a time, so a layout never jumps from one extreme to the other.
  let state = previous.state
  if (state === 'balanced') {
    if (belief >= enter) state = 'detailed'
    else if (belief <= -enter) state = 'compact'
  } else if (state === 'detailed' ? belief < exit : belief > -exit) {
    state = 'balanced'
  }
  const capped = struggling && state === 'detailed'
  if (capped) state = 'balanced'

  const why = capped
    ? 'the reader seems stuck, so no denser layout'
    : state === previous.state
      ? `belief is not past the line to ${state === 'balanced' ? 'leave balanced' : 'return to balanced'}`
      : state === 'balanced'
        ? `belief fell back inside the exit line ${exit}`
        : `belief passed the enter line ${enter}`

  return {
    ...decision,
    next: { state, belief, friction: level, struggling },
    reason: `${previous.state} → ${state}: belief ${belief.toFixed(2)}; ${why}`,
  }
}
