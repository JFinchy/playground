/**
 * The client code the renderer needs. Pass `hooks` to your `LiveSocket`:
 * `new LiveSocket('/live', Socket, { hooks: { ...hooks } })`.
 */

/**
 * On each screen. LiveView's patcher reorders elements by moving them, and a moved element loses
 * focus: this puts it back.
 */
const StreamUiScreen = {
  beforeUpdate() {
    const active = document.activeElement
    this.focused = this.el.contains(active) ? active : null
  },
  updated() {
    const { focused } = this
    if (focused?.isConnected && document.activeElement !== focused) focused.focus({ preventScroll: true })
    this.focused = null
  },
}

/**
 * On each slider and select.
 *
 * LiveView leaves the value of a focused control alone, so that a patch cannot undo what the user
 * is doing. Here the server's value is the truth whether or not the control has focus, so the hook
 * writes it from `data-sui-value`. While a change is on its way, LiveView locks the element and
 * holds patches to it back, so an older value never overtakes what the user has since chosen.
 */
const StreamUiControl = {
  mounted() {
    const control = this.el
    const event = control.localName === 'select' ? 'change' : 'input'
    control.addEventListener(event, () => {
      const { suiId: id, suiScreen: screen, suiTarget: target } = control.dataset
      const payload = { id, screen, value: control.value }
      // With a reply handler, a push made while disconnected is dropped without an error.
      // A component's `@myself` arrives as its number, a selector as itself.
      this.pushEventTo(target ? Number(target) || target : control, 'sui:change', payload, () => this.sync())
    })
    this.sync()
  },
  updated() {
    this.sync()
  },
  sync() {
    // Locked, this element's attributes are the old ones: patches are waiting on a copy of it.
    if (this.el.hasAttribute('data-phx-ref-lock')) return
    const value = this.el.dataset.suiValue
    if (this.el.value !== value) this.el.value = value
  },
}

export const hooks = { StreamUiScreen, StreamUiControl }
