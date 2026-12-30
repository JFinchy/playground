/** What both ends agree on, beyond AG-UI itself. */

/** `activityType` of the activity message that carries one stream-ui screen. */
export const ACTIVITY_TYPE = 'techstore.stream-ui'

/** The member of `RunAgentInput.forwardedProps` that carries a user's interaction. */
export const FORWARDED_KEY = 'techstore.stream-ui'

/**
 * One wire line of a stream-ui stream, as it travels in the activity's `content.ops`:
 * the operation itself, or the line verbatim when it is not an operation that JSON can
 * carry faithfully, or null for a line over the size cap, which was not kept.
 */
export type Entry = Record<string, unknown> | string | null

export type ControlValue = number | string

export type Interaction =
  /** A slider or select was changed. `value` is what the control now shows. */
  | { readonly type: 'change'; readonly surfaceId: string; readonly nodeId: string; readonly value: ControlValue }
  /** A button or a product's button was pressed. `values` holds every control on that screen. */
  | {
      readonly type: 'action'
      readonly surfaceId: string
      readonly nodeId: string
      readonly action: string
      readonly values: Readonly<Record<string, ControlValue>>
    }

const NODE_ID = /^[A-Za-z0-9_-]{1,64}$/

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)

const isValue = (value: unknown): value is ControlValue => typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))

/** The interaction in a run input, if it has one. Throws if it has a malformed one. */
export function readInteraction(forwardedProps: unknown): Interaction | undefined {
  const ours = isObject(forwardedProps) ? forwardedProps[FORWARDED_KEY] : undefined
  if (ours === undefined) return undefined
  const raw = isObject(ours) ? ours.interaction : undefined
  if (isObject(raw)) {
    const { type, surfaceId, nodeId, value, action, values } = raw
    if (typeof surfaceId === 'string' && typeof nodeId === 'string' && NODE_ID.test(nodeId)) {
      if (type === 'change' && isValue(value)) return { type, surfaceId, nodeId, value }
      if (type === 'action' && typeof action === 'string' && isObject(values) && Object.values(values).every(isValue)) {
        return { type, surfaceId, nodeId, action, values: values as Record<string, ControlValue> }
      }
    }
  }
  throw new TypeError(`forwardedProps["${FORWARDED_KEY}"] is not an interaction`)
}
