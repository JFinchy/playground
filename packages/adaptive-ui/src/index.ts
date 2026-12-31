export { createAdaptive, OPT_OUT_KEY, STORAGE_KEY, type Adaptive, type AdaptiveOptions, type Explanation } from './adaptive'
export { apply } from './apply'
export {
  classify,
  DISCLAIMER,
  FRICTION_WEIGHTS,
  INITIAL,
  THRESHOLDS,
  WEIGHTS,
  type AdaptiveState,
  type ClassifierState,
  type Contribution,
  type Decision,
} from './classifier'
export { formatExplanation, mountReadout } from './readout'
export {
  extractSignals,
  type Extraction,
  type Friction,
  type FrictionName,
  type Signal,
  type SignalName,
} from './signals'
export { DETAIL_KINDS, type TraceEvent, type ZoneKind, type ZoneView } from './types'
