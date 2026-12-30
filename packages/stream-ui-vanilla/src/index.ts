/**
 * A retained-DOM renderer for `@techstore/stream-ui`: one element per node, created once and
 * then patched from each `Update`, so focus and control state stay with it. Style it with
 * `@techstore/stream-ui/styles.css`.
 */
import { formatCell, formatPrice, formatStatus, type Cell, type StreamUi, type UiNode, type Update } from '@techstore/stream-ui'

interface View {
  el: HTMLElement
  /** Where child nodes go, for those that have any. */
  body: HTMLElement
  /** Put the node's props and value on the element. */
  write: (node: UiNode) => void
}

/** What a view needs from its mount. */
interface Context {
  /** A DOM id that no other node or mount on the page has. */
  domId(node: string, part: string): string
  setValue(id: string, value: number | string): void
  press(id: string): void
}

type NodeOf<K extends UiNode['type']> = Extract<UiNode, { type: K }>

let mounts = 0

export function mountStreamUi(container: Element, ui: StreamUi): () => void {
  const prefix = `sui${++mounts}`
  const views = new Map<string, View>()
  const context: Context = {
    domId: (node, part) => `${prefix}-${node}-${part}`,
    setValue: (id, value) => void ui.setValue(id, value),
    press: (id) => void ui.press(id),
  }

  function create(node: UiNode): View {
    const view = factories[node.type](node.id, context)
    views.set(node.id, view)
    return view
  }

  function write(node: UiNode): void {
    const view = views.get(node.id)
    if (!view) return
    view.write(node)
    // Children are only ever added at the end, so appending the missing ones keeps the order.
    for (const child of node.children) {
      const { el } = views.get(child.id) ?? create(child)
      if (el.parentNode !== view.body) view.body.append(el)
    }
  }

  function drawTree(node: UiNode): void {
    write(node)
    node.children.forEach(drawTree)
  }

  /** First in the root, so that nodes can still be appended after it. */
  const note = h('p', 'sui-status', { role: 'status' })
  function writeStatus(root: HTMLElement): void {
    const { status } = ui.getSnapshot()
    setAttr(root, 'data-status', status)
    const text = formatStatus(status)
    if (text === '') return note.remove()
    setText(note, text)
    if (note.parentNode !== root) root.prepend(note)
  }

  function apply({ added, updated, removed }: Update): void {
    writeStatus(rootView.el)
    for (const id of removed) {
      views.get(id)?.el.remove()
      views.delete(id)
    }
    // A node can be missing here if a later change, still to be delivered, has removed it.
    for (const id of added) {
      const node = ui.getNode(id)
      if (node && !views.has(id)) create(node)
    }
    for (const id of [...added, ...updated]) {
      const node = ui.getNode(id)
      if (node) write(node)
    }
  }

  const { root } = ui.getSnapshot()
  const rootView = create(root)
  drawTree(root)
  writeStatus(rootView.el)
  container.append(rootView.el)
  const unsubscribe = ui.subscribe(apply)

  return () => {
    unsubscribe()
    views.get('root')?.el.remove()
    views.clear()
  }
}

// DOM helpers. Each one writes only what differs, so an unchanged node costs no mutation.

function h<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  attributes: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag)
  if (className) element.className = className
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, value)
  return element
}

function setAttr(element: Element, name: string, value: string | null): void {
  if (value === null) element.removeAttribute(name)
  else if (element.getAttribute(name) !== value) element.setAttribute(name, value)
}

function setText(element: Element, text: string): void {
  const first = element.firstChild
  // Growing the existing text node keeps a reader's selection, unlike replacing it.
  if (first instanceof Text && first === element.lastChild && text !== '') {
    if (first.data !== text) first.data = text
  } else if (element.textContent !== text) element.textContent = text
}

/** Assigning `hidden` records a change even when the value is the same, so compare first. */
function hide(element: HTMLElement, hidden: boolean): void {
  if (element.hidden !== hidden) element.hidden = hidden
}

/** Set a part's text, and hide the part when there is nothing to say. */
function fill(element: HTMLElement, text: string): void {
  setText(element, text)
  hide(element, text === '')
}

/**
 * Make `parent` show `count` items: patch the children it has, drop the surplus, and insert each
 * new one only once it is written, so that it arrives whole.
 */
function reconcile<E extends Element>(parent: Element, count: number, make: () => E, write: (child: E, index: number) => void): void {
  while (parent.children.length > count) parent.lastElementChild!.remove()
  for (let i = 0; i < count; i++) {
    const existing = parent.children[i] as E | undefined
    const child = existing ?? make()
    write(child, i)
    if (!existing) parent.append(child)
  }
}

/** An element whose tag depends on a prop: swapped for a new one, in place, when it changes. */
function retag(view: View, tag: keyof HTMLElementTagNameMap, className: string): HTMLElement {
  if (view.el.localName !== tag) {
    const next = h(tag, className)
    next.append(...view.el.childNodes)
    view.el.replaceWith(next)
    view.el = view.body = next
  }
  return view.el
}

/** A view from one element and a function that writes a node of type `K` onto it. */
function viewOf<K extends UiNode['type']>(el: HTMLElement, write: (node: NodeOf<K>, view: View) => void, body = el): View {
  const view: View = { el, body, write: (node) => write(node as NodeOf<K>, view) }
  return view
}

const textTags = { heading: 'h2', subheading: 'h3', caption: 'small', body: 'p' } as const

function imageBox(className: string, alt: string) {
  const box = h('div', `sui-media ${className}`)
  // The referrer policy has to be there before the first `src`.
  const img = h('img', '', { referrerpolicy: 'no-referrer', alt })
  box.append(img)
  return { box, img }
}

function control(type: 'slider' | 'select', id: string, context: Context) {
  const el = h('div', `sui-control sui-${type}`)
  const label = h('label', 'sui-label', { for: context.domId(id, 'control') })
  el.append(label)
  const name = (input: Element, text: string, fallback: string) => {
    fill(label, text)
    setAttr(input, 'aria-label', text === '' ? fallback : null)
  }
  return { el, name }
}

const factories: Record<UiNode['type'], (id: string, context: Context) => View> = {
  root: () => viewOf<'root'>(h('div', 'sui sui-root'), () => {}),

  unknown: () => viewOf<'unknown'>(h('div', 'sui-unknown'), () => {}),

  layout(id, context) {
    const el = h('div', 'sui-layout')
    const title = h('h3', 'sui-layout__title', { id: context.domId(id, 'title') })
    const body = h('div', 'sui-layout__body')
    el.append(title, body)
    return viewOf<'layout'>(
      el,
      ({ props }) => {
        setAttr(el, 'data-variant', props.variant)
        setAttr(el, 'data-direction', props.direction)
        setAttr(el, 'data-gap', props.gap)
        if (body.style.getPropertyValue('--sui-columns') !== String(props.columns)) {
          body.style.setProperty('--sui-columns', String(props.columns))
        }
        fill(title, props.title)
        setAttr(el, 'role', props.title ? 'group' : null)
        setAttr(el, 'aria-labelledby', props.title ? title.id : null)
      },
      body,
    )
  },

  text: () =>
    viewOf<'text'>(h('p', 'sui-text'), ({ props }, view) => {
      const el = retag(view, textTags[props.variant], 'sui-text')
      setAttr(el, 'data-variant', props.variant)
      setAttr(el, 'data-tone', props.tone)
      setText(el, props.text)
    }),

  list: () =>
    viewOf<'list'>(h('ul', 'sui-list'), ({ props }, view) => {
      const el = retag(view, props.ordered ? 'ol' : 'ul', 'sui-list')
      reconcile(el, props.items.length, () => h('li'), (li, i) => setText(li, props.items[i]!))
    }),

  table() {
    const el = h('div', 'sui-table')
    const table = h('table')
    const caption = h('caption')
    const head = h('thead')
    const headRow = h('tr')
    const body = h('tbody')
    head.append(headRow)
    table.append(caption, head, body)
    el.append(table)
    /** What each row element was last drawn from. Unchanged rows are the same arrays. */
    const drawn = new WeakMap<HTMLTableRowElement, { row: readonly Cell[]; width: number }>()
    return viewOf<'table'>(el, ({ props }) => {
      const { columns, rows } = props
      fill(caption, props.caption)
      hide(head, columns.length === 0)
      reconcile(headRow, columns.length, () => h('th', '', { scope: 'col' }), (th, i) => setText(th, columns[i]!))
      reconcile(body, rows.length, () => h('tr'), (tr, i) => {
        const row = rows[i]!
        const width = columns.length || row.length
        const last = drawn.get(tr)
        if (last?.row === row && last.width === width) return
        drawn.set(tr, { row, width })
        reconcile(tr, width, () => h('td'), (td, c) => setText(td, formatCell(row[c] ?? null)))
      })
    })
  },

  metric() {
    const el = h('div', 'sui-metric')
    const label = h('p', 'sui-metric__label')
    const figure = h('p', 'sui-metric__figure')
    const value = h('span', 'sui-metric__value')
    const unit = h('span', 'sui-metric__unit')
    const delta = h('p', 'sui-metric__delta')
    figure.append(value, ' ', unit)
    el.append(label, figure, delta)
    return viewOf<'metric'>(el, ({ props }) => {
      setAttr(el, 'data-trend', props.trend)
      fill(label, props.label)
      setText(value, props.value === null ? '—' : formatCell(props.value))
      fill(unit, props.unit)
      fill(delta, props.delta)
    })
  },

  button(id, context) {
    const el = h('button', 'sui-button', { type: 'button' })
    el.addEventListener('click', () => context.press(id))
    return viewOf<'button'>(el, ({ props }) => {
      setAttr(el, 'data-variant', props.variant)
      setAttr(el, 'aria-label', props.label === '' ? props.action || 'Button' : null)
      setText(el, props.label)
      if (el.disabled !== props.disabled) el.disabled = props.disabled
    })
  },

  slider(id, context) {
    const { el, name } = control('slider', id, context)
    const output = h('span', 'sui-output', { 'aria-hidden': 'true' })
    const input = h('input', 'sui-range', { type: 'range', id: context.domId(id, 'control') })
    el.append(output, input)
    input.addEventListener('input', () => context.setValue(id, Number(input.value)))
    return viewOf<'slider'>(el, ({ props, value }) => {
      name(input, props.label, 'Value')
      // The range first: a value set against the old one would be clamped.
      setAttr(input, 'min', String(props.min))
      setAttr(input, 'max', String(props.max))
      setAttr(input, 'step', String(props.step))
      if (input.value !== String(value)) input.value = String(value)
      setText(output, formatCell(value))
    })
  },

  select(id, context) {
    const { el, name } = control('select', id, context)
    const select = h('select', 'sui-input', { id: context.domId(id, 'control') })
    el.append(select)
    select.addEventListener('change', () => context.setValue(id, select.value))
    return viewOf<'select'>(el, ({ props, value }) => {
      name(select, props.label, props.placeholder || 'Choose')
      const options = [{ value: '', label: props.placeholder }, ...props.options]
      // The options first: a value that is not offered yet cannot be selected.
      reconcile(select, options.length, () => h('option'), (option, i) => {
        const wanted = options[i]!
        setText(option, wanted.label)
        setAttr(option, 'value', wanted.value)
      })
      if (select.value !== value) select.value = value
    })
  },

  image() {
    const { box, img } = imageBox('sui-image', '')
    return viewOf<'image'>(box, ({ props }) => {
      setAttr(box, 'data-aspect', props.aspect)
      setAttr(img, 'alt', props.alt)
      setAttr(img, 'src', props.src || null)
    })
  },

  product(id, context) {
    const el = h('article', 'sui-product')
    const media = imageBox('sui-product__media', '')
    const badge = h('span', 'sui-product__badge')
    const name = h('h4', 'sui-product__name', { id: context.domId(id, 'name') })
    const rating = h('span', 'sui-product__rating', { role: 'img' })
    const description = h('p', 'sui-product__description')
    const footer = h('div', 'sui-product__footer')
    const price = h('span', 'sui-product__price')
    const button = h('button', 'sui-button', { type: 'button', 'data-variant': 'primary' })
    button.addEventListener('click', () => context.press(id))
    footer.append(price, button)
    el.append(media.box, badge, name, rating, description, footer)
    return viewOf<'product'>(el, ({ props }) => {
      hide(media.box, props.image === '')
      setAttr(media.img, 'src', props.image || null)
      fill(badge, props.badge)
      fill(name, props.name)
      fill(rating, props.rating === null ? '' : `★ ${formatCell(props.rating)}`)
      setAttr(rating, 'aria-label', props.rating === null ? null : `Rated ${formatCell(props.rating)} out of 5`)
      fill(description, props.description)
      fill(price, props.price === null ? '' : formatPrice(props.price, props.currency))
      fill(button, props.buttonLabel)
      setAttr(el, 'aria-labelledby', props.name ? name.id : null)
      setAttr(button, 'aria-describedby', props.name ? name.id : null)
    })
  },
}
