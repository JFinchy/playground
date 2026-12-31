/* The harness's own client code: the LiveSocket, `window.lab` for the browser tests, and the
 * messages to and from a page that shows this one in a frame (`?embed=<its origin>`). */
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
    if (this.el.dataset.embed) this.embed(this.el.dataset.embed)
  },

  updated() {
    this.report?.()
  },

  /** Speak to the embedding page of origin `host`, and listen to nothing else. */
  embed(host) {
    const post = (message) => window.parent.postMessage({ from: 'stream-ui-harness', ...message }, host)
    this.report = () => {
      const { status, fed, total, diagnostics } = this.el.dataset
      post({ type: 'state', status, fed: Number(fed), total: Number(total), diagnostics: Number(diagnostics) })
    }
    this.handleEvent('embed:action', ({ nodeId, action }) => post({ type: 'action', nodeId, action }))
    this.hear = ({ origin, source, data }) => {
      if (origin !== host || source !== window.parent) return
      if (data?.type === 'speed') this.pushEvent('embed:speed', { speed: data.speed })
      else if (data?.type === 'replay') this.pushEvent('replay', {})
    }
    window.addEventListener('message', this.hear)
    document.body.classList.add('embedded')
    this.report()
  },

  destroyed() {
    window.removeEventListener('message', this.hear)
  },
}

const { Socket } = window.Phoenix
const { LiveSocket } = window.LiveView
const csrf = document.querySelector("meta[name='csrf-token']").getAttribute('content')
const liveSocket = new LiveSocket('/live', Socket, { params: { _csrf_token: csrf }, hooks: { ...hooks, Lab } })
liveSocket.connect()
window.liveSocket = liveSocket
