/**
 * React renderer for `@techstore/stream-ui`. Nodes are immutable, so `memo` skips every subtree
 * the stream did not touch, and keys by node id keep elements (and focus) in place. Control
 * state lives in the store, never in a component. Style it with `@techstore/stream-ui/styles.css`.
 */
import { formatCell, formatPrice, formatStatus, type Cell, type StreamUi, type UiNode } from '@techstore/stream-ui'
import { createContext, memo, useContext, useId, useSyncExternalStore, type CSSProperties, type FC } from 'react'

/** What a control tells the store. The host hears of it through `ui.onInteraction`. */
const StoreContext = createContext<Pick<StreamUi, 'setValue' | 'press'>>(null!)

type NodeType = Exclude<UiNode['type'], 'root'>
type NodeOf<K extends NodeType> = Extract<UiNode, { type: K }>
type View<K extends NodeType> = FC<{ node: NodeOf<K> }>

export function StreamUiView({ ui }: { ui: StreamUi }) {
  const getRoot = () => ui.getSnapshot().root
  const getStatus = () => ui.getSnapshot().status
  const root = useSyncExternalStore(ui.subscribe, getRoot, getRoot)
  const status = useSyncExternalStore(ui.subscribe, getStatus, getStatus)
  const note = formatStatus(status)

  return (
    <StoreContext value={ui}>
      <div className="sui sui-root" data-status={status}>
        {note && (
          <p className="sui-status" role="status">
            {note}
          </p>
        )}
        {children(root)}
      </div>
    </StoreContext>
  )
}

const NodeView = memo(function NodeView({ node }: { node: UiNode }) {
  // The root is drawn by `StreamUiView`, and is nobody's child.
  const Component = views[node.type as NodeType] as FC<{ node: UiNode }>
  return <Component node={node} />
})

const children = (node: UiNode) => node.children.map((child) => <NodeView key={child.id} node={child} />)

const Unknown: View<'unknown'> = ({ node }) => <div className="sui-unknown">{children(node)}</div>

const Layout: View<'layout'> = ({ node }) => {
  const titleId = useId()
  const { variant, direction, gap, columns, title } = node.props
  return (
    <div
      className="sui-layout"
      data-variant={variant}
      data-direction={direction}
      data-gap={gap}
      role={title ? 'group' : undefined}
      aria-labelledby={title ? titleId : undefined}
    >
      {title && (
        <h3 className="sui-layout__title" id={titleId}>
          {title}
        </h3>
      )}
      <div className="sui-layout__body" style={{ '--sui-columns': columns } as CSSProperties}>
        {children(node)}
      </div>
    </div>
  )
}

const textTags = { heading: 'h2', subheading: 'h3', caption: 'small', body: 'p' } as const

const Text: View<'text'> = ({ node }) => {
  const { text, variant, tone } = node.props
  const Tag = textTags[variant]
  return (
    <Tag className="sui-text" data-variant={variant} data-tone={tone}>
      {text}
    </Tag>
  )
}

const List: View<'list'> = ({ node }) => {
  const { items, ordered } = node.props
  const Tag = ordered ? 'ol' : 'ul'
  return (
    <Tag className="sui-list">
      {items.map((item, i) => (
        <li key={i}>{item}</li>
      ))}
    </Tag>
  )
}

/** Appending a row keeps the other row arrays, so only the new one is drawn. */
const Row = memo(function Row({ row, width }: { row: readonly Cell[]; width: number }) {
  return (
    <tr>
      {Array.from({ length: width }, (_, i) => (
        <td key={i}>{formatCell(row[i] ?? null)}</td>
      ))}
    </tr>
  )
})

const Table: View<'table'> = ({ node }) => {
  const { columns, rows, caption } = node.props
  return (
    <div className="sui-table">
      <table>
        {caption && <caption>{caption}</caption>}
        {columns.length > 0 && (
          <thead>
            <tr>
              {columns.map((column, i) => (
                <th key={i} scope="col">
                  {column}
                </th>
              ))}
            </tr>
          </thead>
        )}
        <tbody>
          {rows.map((row, i) => (
            <Row key={i} row={row} width={columns.length || row.length} />
          ))}
        </tbody>
      </table>
    </div>
  )
}

const Metric: View<'metric'> = ({ node }) => {
  const { label, value, unit, delta, trend } = node.props
  return (
    <div className="sui-metric" data-trend={trend}>
      {label && <p className="sui-metric__label">{label}</p>}
      <p className="sui-metric__figure">
        <span className="sui-metric__value">{value === null ? '—' : formatCell(value)}</span>{' '}
        {unit && <span className="sui-metric__unit">{unit}</span>}
      </p>
      {delta && <p className="sui-metric__delta">{delta}</p>}
    </div>
  )
}

const Button: View<'button'> = ({ node }) => {
  const store = useContext(StoreContext)
  const { label, variant, action, disabled } = node.props
  return (
    <button
      type="button"
      className="sui-button"
      data-variant={variant}
      aria-label={label === '' ? action || 'Button' : undefined}
      disabled={disabled}
      onClick={() => store.press(node.id)}
    >
      {label}
    </button>
  )
}

const Slider: View<'slider'> = ({ node }) => {
  const store = useContext(StoreContext)
  const inputId = useId()
  const { label, min, max, step } = node.props
  return (
    <div className="sui-control sui-slider">
      {label && (
        <label className="sui-label" htmlFor={inputId}>
          {label}
        </label>
      )}
      <span className="sui-output" aria-hidden="true">
        {formatCell(node.value)}
      </span>
      <input
        type="range"
        className="sui-range"
        id={inputId}
        aria-label={label === '' ? 'Value' : undefined}
        // React applies these before `value`, so the value is not clamped against an old range.
        min={min}
        max={max}
        step={step}
        value={node.value}
        onChange={(event) => store.setValue(node.id, Number(event.currentTarget.value))}
      />
    </div>
  )
}

const Select: View<'select'> = ({ node }) => {
  const store = useContext(StoreContext)
  const selectId = useId()
  const { label, options, placeholder } = node.props
  return (
    <div className="sui-control sui-select">
      {label && (
        <label className="sui-label" htmlFor={selectId}>
          {label}
        </label>
      )}
      <select
        className="sui-input"
        id={selectId}
        aria-label={label === '' ? placeholder || 'Choose' : undefined}
        value={node.value}
        onChange={(event) => store.setValue(node.id, event.currentTarget.value)}
      >
        <option value="">{placeholder}</option>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}

/** A box of a fixed shape, so that nothing below moves when the picture arrives. */
function Picture({ className, src, alt, aspect }: { className: string; src: string; alt: string; aspect?: string }) {
  return (
    <div className={`sui-media ${className}`} data-aspect={aspect}>
      <img referrerPolicy="no-referrer" alt={alt} src={src || undefined} />
    </div>
  )
}

const Image: View<'image'> = ({ node }) => <Picture className="sui-image" {...node.props} />

const Product: View<'product'> = ({ node }) => {
  const store = useContext(StoreContext)
  const nameId = useId()
  const { name, price, currency, image, description, rating, badge, buttonLabel } = node.props
  return (
    <article className="sui-product" aria-labelledby={name ? nameId : undefined}>
      {image && <Picture className="sui-product__media" src={image} alt="" />}
      {badge && <span className="sui-product__badge">{badge}</span>}
      {name && (
        <h4 className="sui-product__name" id={nameId}>
          {name}
        </h4>
      )}
      {rating !== null && (
        <span className="sui-product__rating" role="img" aria-label={`Rated ${formatCell(rating)} out of 5`}>
          {`★ ${formatCell(rating)}`}
        </span>
      )}
      {description && <p className="sui-product__description">{description}</p>}
      <div className="sui-product__footer">
        {price !== null && <span className="sui-product__price">{formatPrice(price, currency)}</span>}
        {buttonLabel && (
          <button
            type="button"
            className="sui-button"
            data-variant="primary"
            aria-describedby={name ? nameId : undefined}
            onClick={() => store.press(node.id)}
          >
            {buttonLabel}
          </button>
        )}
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
