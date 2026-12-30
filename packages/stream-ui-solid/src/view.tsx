/**
 * Solid renderer for `@techstore/stream-ui`. A component runs once per node. The store's nodes
 * are immutable, so `<Key by="id">` holds each in a signal that only fires for a new object, and
 * an element is rewritten only where a value differs. (A Solid store with `reconcile` would not
 * do: it writes into the objects it wraps, which are the stream store's own.) Control state
 * lives in the stream store. Style it with `@techstore/stream-ui/styles.css`.
 */
import { Key } from '@solid-primitives/keyed'
import { formatCell, formatPrice, formatStatus, type Cell, type Snapshot, type StreamUi, type UiNode } from '@techstore/stream-ui'
import { createContext, createEffect, createMemo, createUniqueId, from, Index, Show, useContext, type Component } from 'solid-js'
import { Dynamic } from 'solid-js/web'

/** What a control tells the store. The host hears of it through `ui.onInteraction`. */
const StoreContext = createContext<Pick<StreamUi, 'setValue' | 'press'>>()
const useStore = () => useContext(StoreContext)!

type NodeType = Exclude<UiNode['type'], 'root'>
type NodeOf<K extends NodeType> = Extract<UiNode, { type: K }>
type View<K extends NodeType> = Component<{ node: NodeOf<K> }>

export function StreamUiView(props: { ui: StreamUi }) {
  // Keyed: another store is another screen, drawn from nothing.
  return (
    <Show when={props.ui} keyed>
      {(ui) => <Screen ui={ui} />}
    </Show>
  )
}

function Screen(props: { ui: StreamUi }) {
  // `Screen` is made anew for each store, so reading it once here is right.
  // eslint-disable-next-line solid/reactivity
  const ui = props.ui
  const snapshot = from<Snapshot>((set) => ui.subscribe(() => set(ui.getSnapshot())), ui.getSnapshot())
  // Solid writes a lone dynamic attribute whenever its effect runs, so the memos stop it here.
  const status = createMemo(() => snapshot().status)
  const note = () => formatStatus(status())

  return (
    <StoreContext.Provider value={ui}>
      <div class="sui sui-root" data-status={status()}>
        <Show when={note()}>
          <p class="sui-status" role="status">
            {note()}
          </p>
        </Show>
        <Children node={snapshot().root} />
      </div>
    </StoreContext.Provider>
  )
}

function Children(props: { node: UiNode }) {
  return (
    <Key each={props.node.children as UiNode[]} by="id">
      {(child) => <NodeView node={child()} />}
    </Key>
  )
}

/** A node that changes type under one id (removed and added in one chunk) gets the other view. */
function NodeView(props: { node: UiNode }) {
  // The root is drawn by `Screen`, and is nobody's child.
  return <Dynamic component={views[props.node.type as NodeType] as Component<{ node: UiNode }>} node={props.node} />
}

const Unknown: View<'unknown'> = (props) => (
  <div class="sui-unknown">
    <Children node={props.node} />
  </div>
)

const Layout: View<'layout'> = (props) => {
  const titleId = createUniqueId()
  return (
    <div
      class="sui-layout"
      data-variant={props.node.props.variant}
      data-direction={props.node.props.direction}
      data-gap={props.node.props.gap}
      role={props.node.props.title ? 'group' : undefined}
      aria-labelledby={props.node.props.title ? titleId : undefined}
    >
      <Show when={props.node.props.title}>
        <h3 class="sui-layout__title" id={titleId}>
          {props.node.props.title}
        </h3>
      </Show>
      <div class="sui-layout__body" style={{ '--sui-columns': String(props.node.props.columns) }}>
        <Children node={props.node} />
      </div>
    </div>
  )
}

const textTags = { heading: 'h2', subheading: 'h3', caption: 'small', body: 'p' } as const

const Text: View<'text'> = (props) => (
  <Dynamic
    component={textTags[props.node.props.variant]}
    class="sui-text"
    data-variant={props.node.props.variant}
    data-tone={props.node.props.tone}
  >
    {props.node.props.text}
  </Dynamic>
)

// `<Index>` keys by position: entries are only appended or replaced, and are plain values.
const List: View<'list'> = (props) => (
  <Dynamic component={props.node.props.ordered ? 'ol' : 'ul'} class="sui-list">
    <Index each={props.node.props.items}>{(item) => <li>{item()}</li>}</Index>
  </Dynamic>
)

const cellsOf = (row: readonly Cell[], width: number) => Array.from({ length: width || row.length }, (_, i) => row[i] ?? null)

const Table: View<'table'> = (props) => {
  // A memo, so that a new row does not make the others work out their cells again.
  const width = createMemo(() => props.node.props.columns.length)
  return (
    <div class="sui-table">
      <table>
        <Show when={props.node.props.caption}>
          <caption>{props.node.props.caption}</caption>
        </Show>
        <Show when={width() > 0}>
          <thead>
            <tr>
              <Index each={props.node.props.columns}>{(column) => <th scope="col">{column()}</th>}</Index>
            </tr>
          </thead>
        </Show>
        <tbody>
          <Index each={props.node.props.rows}>
            {(row) => (
              <tr>
                <Index each={cellsOf(row(), width())}>{(cell) => <td>{formatCell(cell())}</td>}</Index>
              </tr>
            )}
          </Index>
        </tbody>
      </table>
    </div>
  )
}

const Metric: View<'metric'> = (props) => (
  <div class="sui-metric" data-trend={props.node.props.trend}>
    <Show when={props.node.props.label}>
      <p class="sui-metric__label">{props.node.props.label}</p>
    </Show>
    <p class="sui-metric__figure">
      <span class="sui-metric__value">{props.node.props.value === null ? '—' : formatCell(props.node.props.value)}</span>{' '}
      <Show when={props.node.props.unit}>
        <span class="sui-metric__unit">{props.node.props.unit}</span>
      </Show>
    </p>
    <Show when={props.node.props.delta}>
      <p class="sui-metric__delta">{props.node.props.delta}</p>
    </Show>
  </div>
)

const Button: View<'button'> = (props) => {
  const store = useStore()
  return (
    <button
      type="button"
      class="sui-button"
      data-variant={props.node.props.variant}
      aria-label={props.node.props.label === '' ? props.node.props.action || 'Button' : undefined}
      disabled={props.node.props.disabled}
      onClick={() => store.press(props.node.id)}
    >
      {props.node.props.label}
    </button>
  )
}

const Slider: View<'slider'> = (props) => {
  const store = useStore()
  const inputId = createUniqueId()
  let input!: HTMLInputElement
  // One effect, in this order: a value set against an old range or step would be clamped.
  createEffect(() => {
    const { min, max, step } = props.node.props
    input.min = String(min)
    input.max = String(max)
    input.step = String(step)
    const value = String(props.node.value)
    if (input.value !== value) input.value = value
  })
  return (
    <div class="sui-control sui-slider">
      <Show when={props.node.props.label}>
        <label class="sui-label" for={inputId}>
          {props.node.props.label}
        </label>
      </Show>
      <span class="sui-output" aria-hidden="true">
        {formatCell(props.node.value)}
      </span>
      <input
        ref={input}
        type="range"
        class="sui-range"
        id={inputId}
        aria-label={props.node.props.label === '' ? 'Value' : undefined}
        onInput={(event) => store.setValue(props.node.id, Number(event.currentTarget.value))}
      />
    </div>
  )
}

const Select: View<'select'> = (props) => {
  const store = useStore()
  const selectId = createUniqueId()
  let select!: HTMLSelectElement
  // Runs for every new node, so also when only the options changed, and `createEffect` runs
  // after the DOM is written, so they are there to be chosen from.
  createEffect(() => {
    const { value } = props.node
    if (select.value !== value) select.value = value
  })
  return (
    <div class="sui-control sui-select">
      <Show when={props.node.props.label}>
        <label class="sui-label" for={selectId}>
          {props.node.props.label}
        </label>
      </Show>
      <select
        ref={select}
        class="sui-input"
        id={selectId}
        aria-label={props.node.props.label === '' ? props.node.props.placeholder || 'Choose' : undefined}
        onChange={(event) => store.setValue(props.node.id, event.currentTarget.value)}
      >
        <option value="">{props.node.props.placeholder}</option>
        <Index each={props.node.props.options}>{(option) => <option value={option().value}>{option().label}</option>}</Index>
      </select>
    </div>
  )
}

/** A box of a fixed shape, so that nothing below moves when the picture arrives. */
function Picture(props: { class: string; src: string; alt: string; aspect?: string }) {
  return (
    <div class={`sui-media ${props.class}`} data-aspect={props.aspect}>
      <img referrerpolicy="no-referrer" alt={props.alt} src={props.src || undefined} />
    </div>
  )
}

const Image: View<'image'> = (props) => (
  <Picture class="sui-image" src={props.node.props.src} alt={props.node.props.alt} aspect={props.node.props.aspect} />
)

const Product: View<'product'> = (props) => {
  const store = useStore()
  const nameId = createUniqueId()
  const describedBy = createMemo(() => (props.node.props.name ? nameId : undefined))
  return (
    <article class="sui-product" aria-labelledby={describedBy()}>
      <Show when={props.node.props.image}>
        <Picture class="sui-product__media" src={props.node.props.image} alt="" />
      </Show>
      <Show when={props.node.props.badge}>
        <span class="sui-product__badge">{props.node.props.badge}</span>
      </Show>
      <Show when={props.node.props.name}>
        <h4 class="sui-product__name" id={nameId}>
          {props.node.props.name}
        </h4>
      </Show>
      <Show when={props.node.props.rating !== null}>
        <span class="sui-product__rating" role="img" aria-label={`Rated ${formatCell(props.node.props.rating)} out of 5`}>
          {`★ ${formatCell(props.node.props.rating)}`}
        </span>
      </Show>
      <Show when={props.node.props.description}>
        <p class="sui-product__description">{props.node.props.description}</p>
      </Show>
      <div class="sui-product__footer">
        <Show when={props.node.props.price !== null}>
          <span class="sui-product__price">{formatPrice(props.node.props.price!, props.node.props.currency)}</span>
        </Show>
        <Show when={props.node.props.buttonLabel}>
          <button
            type="button"
            class="sui-button"
            data-variant="primary"
            aria-describedby={describedBy()}
            onClick={() => store.press(props.node.id)}
          >
            {props.node.props.buttonLabel}
          </button>
        </Show>
      </div>
    </article>
  )
}

const views: { [K in NodeType]: View<K> } = {
  unknown: Unknown,
  layout: Layout,
  text: Text,
  list: List,
  table: Table,
  metric: Metric,
  button: Button,
  slider: Slider,
  select: Select,
  image: Image,
  product: Product,
}
