import { apply } from './apply'
import { DISCLAIMER, INITIAL, classify, type AdaptiveState, type ClassifierState, type Decision } from './classifier'
import { collect, type Collector } from './collect'
import { extractSignals } from './signals'

export const STORAGE_KEY = 'techstore.adaptive-ui'
/** The one thing kept after a reader opts out. */
export const OPT_OUT_KEY = 'techstore.adaptive-ui.opt-out'

export type AdaptiveOptions = {
  /**
   * The host's own switch. False observes, stores and applies nothing, and is not
   * remembered. True does not override a reader who has opted out.
   */
  enabled?: boolean
  /** Gets the attributes, and is searched for zones. Defaults to the <html> element. */
  root?: HTMLElement
  /** Where the carried-over state lives. Defaults to sessionStorage; null keeps it in memory. */
  storage?: Storage | null
  /**
   * Where the reader's opt-out is remembered, as a single flag. Defaults to localStorage, so
   * it outlives the session; null remembers it only until the page is left.
   */
  optOutStorage?: Storage | null
}

export type Explanation = {
  enabled: boolean
  /** What the page is showing now, or null if nothing has been applied. */
  applied: AdaptiveState | null
  struggling: boolean
  /** The decision made at the last navigation. */
  last: Decision | null
  /** What this page's behaviour would decide. It is not applied until a navigation. */
  preview: Decision | null
  disclaimer: string
}

export type Adaptive = {
  readonly enabled: boolean
  /** Call at a navigation, before rendering the new page. The only time layout changes. */
  navigate(): void
  /**
   * The reader's choice, remembered. False removes the attributes and all stored state at
   * once and saves the opt-out flag; true removes the flag.
   */
  setEnabled(enabled: boolean): void
  explain(): Explanation
  /** Stops observing and removes the attributes. Stored state is kept. */
  destroy(): void
}

type Saved = { v: 1; classifier: ClassifierState; last: Decision | null }

export function createAdaptive(options: AdaptiveOptions = {}): Adaptive {
  const root = options.root ?? document.documentElement
  const win = root.ownerDocument.defaultView!
  const storage = options.storage === undefined ? browserStore(win, 'sessionStorage') : options.storage
  const optOutStorage =
    options.optOutStorage === undefined ? browserStore(win, 'localStorage') : options.optOutStorage
  const optedOut = () => {
    try {
      return (optOutStorage?.getItem(OPT_OUT_KEY) ?? null) !== null
    } catch {
      return false
    }
  }
  let hostOff = options.enabled === false
  let enabled = !hostOff && !optedOut()
  let current = INITIAL
  let applied: ClassifierState | null = null
  let last: Decision | null = null
  let collector: Collector | null = null

  const forget = () => {
    try {
      storage?.removeItem(STORAGE_KEY)
    } catch {
      // Storage can be blocked. There is then nothing to forget.
    }
  }

  const show = (state: ClassifierState | null) => {
    applied = state
    apply(root, state)
  }

  const evaluate = () => classify(current, extractSignals(collector!.trace(), win.performance.now()))

  const commit = () => {
    last = evaluate()
    current = last.next
    try {
      storage?.setItem(STORAGE_KEY, JSON.stringify({ v: 1, classifier: current, last } satisfies Saved))
    } catch {
      // Blocked or full storage: the state still carries over within this page.
    }
    collector!.reset()
  }

  const turn = (on: boolean) => {
    if (on === enabled) return
    enabled = on
    current = INITIAL
    last = null
    collector?.stop()
    collector = on ? collect(root) : null
    // Turning on applies nothing until the next navigation.
    if (!on) {
      forget()
      show(null)
    }
  }

  // Another tab may have opted out without this one hearing of it.
  const stillOn = () => {
    if (enabled && optedOut()) turn(false)
    return enabled
  }

  // The reader changed their mind in another tab.
  const changed = (event: StorageEvent) => {
    if (event.storageArea !== optOutStorage || event.key !== OPT_OUT_KEY) return
    if (event.newValue !== null) turn(false)
    else if (!hostOff) turn(true)
  }

  // A full page load: keep what this page showed for the next one, without applying it.
  const leaving = () => {
    if (stillOn()) commit()
  }

  if (enabled) {
    const saved = load(storage)
    if (saved) ({ classifier: current, last } = saved)
    show(current)
    collector = collect(root)
  } else {
    forget()
    show(null)
  }
  // Back from the back/forward cache: the reader is mid-page, so apply nothing.
  const restored = (event: PageTransitionEvent) => {
    if (event.persisted && stillOn()) collector!.reset()
  }
  win.addEventListener('pagehide', leaving)
  win.addEventListener('pageshow', restored)
  win.addEventListener('storage', changed)

  return {
    get enabled() {
      return enabled
    },
    navigate() {
      if (!stillOn()) return
      commit()
      show(current)
    },
    setEnabled(next) {
      if (next) hostOff = false
      try {
        if (next) optOutStorage?.removeItem(OPT_OUT_KEY)
        else optOutStorage?.setItem(OPT_OUT_KEY, '1')
      } catch {
        // Storage can be blocked or full. The choice still holds until the page is left.
      }
      turn(next)
    },
    explain: () => ({
      enabled,
      applied: applied?.state ?? null,
      struggling: applied?.struggling ?? false,
      last,
      preview: enabled ? evaluate() : null,
      disclaimer: DISCLAIMER,
    }),
    destroy() {
      win.removeEventListener('pagehide', leaving)
      win.removeEventListener('pageshow', restored)
      win.removeEventListener('storage', changed)
      collector?.stop()
      collector = null
      enabled = false
      show(null)
    },
  }
}

function browserStore(win: Window, kind: 'sessionStorage' | 'localStorage'): Storage | null {
  try {
    return win[kind]
  } catch {
    return null
  }
}

function load(storage: Storage | null): Saved | null {
  try {
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? 'null') as Saved | null
    const c = saved?.classifier
    const valid =
      saved?.v === 1 &&
      c !== undefined &&
      ['compact', 'balanced', 'detailed'].includes(c.state) &&
      Number.isFinite(c.belief) &&
      Number.isFinite(c.friction) &&
      typeof c.struggling === 'boolean'
    if (!valid) return null
    // The last decision is only for the readout: drop it rather than show a broken one.
    const shown = Array.isArray(saved.last?.contributions) && Array.isArray(saved.last?.friction)
    return { ...saved, last: shown ? saved.last : null }
  } catch {
    return null
  }
}
