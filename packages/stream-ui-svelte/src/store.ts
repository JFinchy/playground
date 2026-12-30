import type { StreamUi, UiNode } from '@techstore/stream-ui'
import { createContext } from 'svelte'

/** What a control tells the store. The host hears of it through `ui.onInteraction`. */
export const [getStore, setStore] = createContext<Pick<StreamUi, 'setValue' | 'press'>>()

export type NodeOf<K extends UiNode['type']> = Extract<UiNode, { type: K }>
