import type { StreamUi } from '@techstore/stream-ui'
import { render } from 'solid-js/web'
import { StreamUiView } from './view'

/** For a host that is not itself a Solid app. Unmounting clears `container`, so give it an empty one. */
export function mountStreamUi(container: Element, ui: StreamUi): () => void {
  return render(() => <StreamUiView ui={ui} />, container)
}
