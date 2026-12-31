import type { StreamUi } from '@techstore/stream-ui'
import { mount, unmount } from 'svelte'
import StreamUiView from './StreamUiView.svelte'

/** For a host that is not itself a Svelte app. */
export function mountStreamUi(container: Element, ui: StreamUi): () => void {
  const view = mount(StreamUiView, { target: container, props: { ui } })
  return () => void unmount(view)
}
