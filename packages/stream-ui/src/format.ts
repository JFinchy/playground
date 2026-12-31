/** The contract's text formats, so that every TypeScript renderer prints the same characters. */
import type { Cell } from './schema'
import type { Status } from './stream'

export function formatCell(cell: Cell): string {
  if (cell === null) return ''
  if (typeof cell === 'boolean') return cell ? 'Yes' : 'No'
  return String(cell)
}

export function formatPrice(price: number, currency: string): string {
  return `${currency === 'USD' ? '$' : `${currency} `}${price.toFixed(2)}`
}

const NOTES: Partial<Record<Status, string>> = {
  failed: 'This screen could not be completed.',
  cancelled: 'This screen was cancelled.',
  truncated: 'This screen was cut off before it finished.',
}

/** What to tell the reader about a screen that will not finish, or '' if there is nothing to tell. */
export const formatStatus = (status: Status): string => NOTES[status] ?? ''
