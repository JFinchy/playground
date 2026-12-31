/**
 * What the package exports, for hosts whose type-check cannot read `.svelte` files.
 * `test/kit.ts` fails to type-check if the source and this disagree.
 */
import type { StreamUi } from '@techstore/stream-ui'
import type { Component } from 'svelte'

/** For a host that is not itself a Svelte app. */
export declare function mountStreamUi(container: Element, ui: StreamUi): () => void

export declare const StreamUiView: Component<{ ui: StreamUi }>
