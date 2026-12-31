/**
 * A stand-in for the browser API, for tests and for trying tools where there is none. It copies
 * what Chrome 151 to 159 were seen to do: names are unique, aborting the signal unregisters,
 * input and output cross as JSON, `inputSchema` is NOT enforced, and a thrown error reaches the
 * caller as a generic one. It is not an implementation of the specification.
 */

export type DoubleShape = 'chrome' | 'draft'

export interface ListedTool {
  name: string
  title?: string
  description: string
  inputSchema?: object
  outputSchema?: object
  annotations?: object
}

export interface WebMcpDouble {
  list(): ListedTool[]
  /** The dictionary exactly as it was passed to `registerTool`. */
  raw(name: string): unknown
  invoke(name: string, input?: unknown, options?: { signal?: AbortSignal }): Promise<unknown>
  uninstall(): void
}

interface Entry {
  listed: ListedTool
  raw: unknown
  execute: (input: unknown, options: { signal: AbortSignal }) => unknown
}

interface Dictionary extends ListedTool {
  execute: Entry['execute']
  signal?: AbortSignal
  naturalLanguageProperties?: Omit<ListedTool, 'name'>
}

/** `shape` picks the API: Chrome's `document.modelContext`, or the draft's `window.toolManager`. */
export function installWebMcpDouble(target: object = globalThis.window, shape: DoubleShape = 'chrome'): WebMcpDouble {
  const tools = new Map<string, Entry>()

  const registerTool = async (dictionary: Dictionary, options: { signal?: AbortSignal } = {}) => {
    const signal = shape === 'chrome' ? options.signal : dictionary.signal
    const properties = shape === 'chrome' ? dictionary : dictionary.naturalLanguageProperties
    const { name } = dictionary
    if (!/^[A-Za-z0-9_.-]{1,128}$/.test(name)) throw new DOMException('Invalid tool name', 'InvalidStateError')
    if (tools.has(name)) throw new DOMException('Duplicate tool name', 'InvalidStateError')
    if (!properties?.description) throw new DOMException('A tool needs a description', 'InvalidStateError')
    if (shape === 'draft' && !(properties.inputSchema && properties.outputSchema))
      throw new TypeError('The draft requires inputSchema and outputSchema')
    signal?.throwIfAborted()

    const { title, description, inputSchema, outputSchema, annotations } = properties
    tools.set(name, {
      listed: { name, title, description, inputSchema, outputSchema, annotations },
      raw: dictionary,
      execute: dictionary.execute,
    })
    signal?.addEventListener('abort', () => tools.delete(name), { once: true })
  }

  const [host, key] =
    shape === 'chrome'
      ? [(target as { document: object }).document, 'modelContext']
      : [target, 'toolManager']
  Object.defineProperty(host, key, { configurable: true, value: { registerTool } })

  return {
    list: () => [...tools.values()].map((entry) => entry.listed),
    raw: (name) => tools.get(name)?.raw,
    async invoke(name, input = {}, options = {}) {
      const entry = tools.get(name)
      if (!entry) throw new DOMException(`No tool named ${name}`, 'NotFoundError')
      const copy = JSON.parse(JSON.stringify(input))
      let output: unknown
      try {
        output = await entry.execute(copy, { signal: options.signal ?? new AbortController().signal })
      } catch {
        throw new DOMException('Tool execution failed.', 'OperationError')
      }
      return JSON.parse(JSON.stringify(output ?? null))
    },
    uninstall() {
      tools.clear()
      delete (host as Record<string, unknown>)[key]
    },
  }
}
