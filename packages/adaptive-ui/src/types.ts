/** What a zone contains. It never depends on how the zone is currently rendered. */
export type ZoneKind = 'summary' | 'media' | 'specs' | 'price-breakdown' | 'fine-print'

/** The kinds whose reading says something about wanting detail. */
export const DETAIL_KINDS: ReadonlySet<ZoneKind> = new Set(['specs', 'price-breakdown', 'fine-print'])

export type ZoneView = {
  id: string
  kind: ZoneKind
  /** Words currently rendered in the zone. */
  words: number
  /** 0..1: how much of the zone (or of the viewport, if the zone is taller) is on screen. */
  visible: number
}

/** One thing the reader or the page did. `t` is in milliseconds on any steady clock. */
export type TraceEvent =
  | { type: 'view'; t: number; zones: ZoneView[] }
  | { type: 'hidden'; t: number }
  | { type: 'visible'; t: number }
  | { type: 'scroll'; t: number; y: number; viewportHeight: number }
  | { type: 'pointer'; t: number; x: number; y: number; pointerType: string }
  | { type: 'click'; t: number; x: number; y: number; primary?: boolean; repeatable?: boolean }
  | { type: 'key'; t: number }
  | { type: 'select'; t: number; zone: ZoneKind | null }
  | { type: 'expand'; t: number; zone: ZoneKind | null }
  | { type: 'edit'; t: number; field: string; length: number }
