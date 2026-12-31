/**
 * What the package exports, for hosts. They type-check against this instead of the source,
 * whose JSX is Solid's and would be read with the host's JSX settings (React's, in the lab).
 * `test/kit.ts` fails to type-check if the source and this disagree.
 */
import type { StreamUi } from '@techstore/stream-ui'
import type { Component } from 'solid-js'

/** For a host that is not itself a Solid app. Unmounting clears `container`, so give it an empty one. */
export declare function mountStreamUi(container: Element, ui: StreamUi): () => void

export declare const StreamUiView: Component<{ ui: StreamUi }>
