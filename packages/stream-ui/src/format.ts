/** The contract's text formats, so that every TypeScript renderer prints the same characters. */
import type { Cell } from './schema'

export function formatCell(cell: Cell): string {
  if (cell === null) return ''
  if (typeof cell === 'boolean') return cell ? 'Yes' : 'No'
  return String(cell)
}

export function formatPrice(price: number, currency: string): string {
  return `${currency === 'USD' ? '$' : `${currency} `}${price.toFixed(2)}`
}
