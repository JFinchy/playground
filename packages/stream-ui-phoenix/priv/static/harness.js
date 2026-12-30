/* The harness's own client code: the LiveSocket, and `window.lab` for the browser tests. */
import { hooks } from './stream_ui_phoenix.js'

/** Each call goes to the LiveView process and resolves once the page has been patched. */
const Lab = {
  mounted() {
    const call = async (event, payload = {}) => (await this.pushEvent(`lab:${event}`, payload)).result
    window.lab = {
      push: (text) => call('push', { text }),
      end: (status) => call('end', { status }),
      reopen: () => call('reopen'),
      setValue: (id, value) => call('setValue', { id, value }),
      press: (id) => call('press', { id }),
      snapshot: () => call('snapshot'),
      heard: () => call('heard'),
      mount: (where) => call('mount', { where }),
      unmount: (where) => call('unmount', { where }),
    }
  },
}

const { Socket } = window.Phoenix
const { LiveSocket } = window.LiveView
const csrf = document.querySelector("meta[name='csrf-token']").getAttribute('content')
const liveSocket = new LiveSocket('/live', Socket, { params: { _csrf_token: csrf }, hooks: { ...hooks, Lab } })
liveSocket.connect()
window.liveSocket = liveSocket
