import type { StreamUi } from '@techstore/stream-ui'
import { createRoot } from 'react-dom/client'
import { StreamUiView } from './view'

/** For a host that is not itself a React app. React takes over `container`, so give it an empty one. */
export function mountStreamUi(container: Element, ui: StreamUi): () => void {
  const root = createRoot(container)
  root.render(<StreamUiView ui={ui} />)
  return () => root.unmount()
}
