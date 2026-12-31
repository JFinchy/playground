import type { StreamUi, UiNode } from '../src/index'

/** One wire line per operation, each terminated by a newline. */
export const wire = (...ops: object[]): string => ops.map((op) => JSON.stringify(op) + '\n').join('')

export const add = (id: string, type: string, props: object = {}, parent?: string) => ({ op: 'add', id, type, ...(parent ? { parent } : {}), props })

export function nodeOf<T extends UiNode['type']>(ui: StreamUi, id: string, type: T): Extract<UiNode, { type: T }> {
  const node = ui.getNode(id)
  if (node?.type !== type) throw new Error(`expected ${type} "${id}", got ${node?.type ?? 'nothing'}`)
  return node as Extract<UiNode, { type: T }>
}

export function walk(node: UiNode, visit: (node: UiNode, depth: number) => void, depth = 0): void {
  visit(node, depth)
  for (const child of node.children) walk(child, visit, depth + 1)
}
