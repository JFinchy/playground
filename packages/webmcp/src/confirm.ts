export interface ConfirmationRequest {
  tool: string
  title: string
  /** Plain text. Never render it as HTML: it can quote what the agent sent. */
  message: string
}

/**
 * The default way to ask: a modal dialog drawn by the page. Cancel has the focus, Escape
 * cancels, and only a real input event can confirm, so a script calling `.click()` cannot.
 * (It cannot stop an agent that drives the mouse and keyboard; nothing in a page can.)
 * Resolves `false` wherever there is no page to draw on.
 */
export function confirmWithDialog(request: ConfirmationRequest, signal?: AbortSignal): Promise<boolean> {
  const document = globalThis.document
  const dialog = document?.createElement('dialog')
  if (!dialog || typeof dialog.showModal !== 'function' || signal?.aborted) return Promise.resolve(false)

  dialog.dataset.webmcpConfirm = request.tool
  dialog.setAttribute('aria-label', 'Confirm agent action')
  dialog.style.cssText =
    'max-width:24rem;padding:1.25rem;border:1px solid #ccc;border-radius:12px;font:14px/1.5 system-ui,sans-serif;color:#111;background:#fff'

  const heading = document.createElement('h2')
  heading.textContent = `An AI agent wants to: ${request.title}`
  heading.style.cssText = 'margin:0 0 .5rem;font-size:1rem;font-weight:700'
  const message = document.createElement('p')
  message.textContent = request.message
  message.style.cssText = 'margin:0 0 1rem;overflow-wrap:anywhere'
  const actions = document.createElement('div')
  actions.style.cssText = 'display:flex;gap:.5rem;justify-content:flex-end'
  const [cancel, confirm] = ['Cancel', 'Confirm'].map((label) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.style.cssText = 'padding:.4rem .9rem;border:1px solid #888;border-radius:8px;background:#fff;cursor:pointer'
    actions.append(button)
    return button
  })
  cancel.autofocus = true
  dialog.append(heading, message, actions)

  return new Promise((resolve) => {
    const settle = (confirmed: boolean) => {
      signal?.removeEventListener('abort', decline)
      dialog.remove()
      resolve(confirmed)
    }
    const decline = () => settle(false)
    signal?.addEventListener('abort', decline)
    cancel.addEventListener('click', decline)
    confirm.addEventListener('click', (event) => {
      if (event.isTrusted) settle(true)
    })
    dialog.addEventListener('cancel', decline)
    dialog.addEventListener('close', decline)
    document.body.append(dialog)
    dialog.showModal()
  })
}
