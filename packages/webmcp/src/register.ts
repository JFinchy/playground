import { createDomAdapter } from './dom-adapter'
import { createExecutor, type ExecutorOptions } from './execute'
import { STOREFRONT_TOOLS, type ToolDefinition } from './tools'

/** Which API the tools went to; `null` when the browser has neither. */
export type Surface = 'document.modelContext' | 'window.toolManager'

export interface RegisterOptions extends Omit<ExecutorOptions, 'adapter'> {
  /** Defaults to `createDomAdapter()`, which works on the shared storefront markup. */
  adapter?: ExecutorOptions['adapter']
  /** Abort to unregister, for example in an effect's cleanup. */
  signal?: AbortSignal
  /** For tests. */
  window?: unknown
}

export interface Registration {
  surface: Surface | null
  toolNames: string[]
  /** Why any tool could not be registered. */
  errors: unknown[]
  unregister(): void
}

type Callback = ReturnType<ReturnType<typeof createExecutor>>
type Register = (tool: ToolDefinition, execute: Callback, signal: AbortSignal) => unknown

interface Host {
  document?: { modelContext?: { registerTool?: (tool: object, options: object) => unknown } }
  toolManager?: { registerTool?: (tool: object) => unknown }
}

/**
 * Finds the API this browser has. Chrome's origin trial (149 on) implements
 * `document.modelContext`. The draft of December 2026 replaced it with `window.toolManager`,
 * which is tried second so that it takes over once a browser drops the first.
 * `navigator.modelContext` is not tried: Chrome removed it in 152.
 */
function detect(host: Host | undefined): { surface: Surface; register: Register } | null {
  const modelContext = host?.document?.modelContext
  if (typeof modelContext?.registerTool === 'function') {
    return {
      surface: 'document.modelContext',
      register: (tool, execute, signal) =>
        modelContext.registerTool!(
          {
            name: tool.name,
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema,
            outputSchema: tool.outputSchema,
            annotations: {
              readOnlyHint: tool.effect === 'none',
              consequentialHint: tool.effect === 'consequential',
              untrustedContentHint: tool.outputTrust === 'untrusted',
            },
            execute,
          },
          { signal },
        ),
    }
  }

  const toolManager = host?.toolManager
  if (typeof toolManager?.registerTool === 'function') {
    return {
      surface: 'window.toolManager',
      register: (tool, execute, signal) =>
        toolManager.registerTool!({
          name: tool.name,
          execute,
          signal,
          naturalLanguageProperties: {
            title: tool.title,
            description: tool.description,
            inputSchema: tool.inputSchema,
            outputSchema: tool.outputSchema,
            annotations: { effectHint: tool.effect, outputTrustHint: tool.outputTrust, audienceHint: 'user' },
          },
        }),
    }
  }

  return null
}

/**
 * Register the storefront's tools with the browser's agent API. A no-op where there is none,
 * including on a server. It never rejects: what could not be registered is in `errors`.
 */
export async function registerStorefrontTools(options: RegisterOptions = {}): Promise<Registration> {
  const host = ('window' in options ? options.window : globalThis.window) as Host | undefined
  const found = detect(host)
  if (!found || options.signal?.aborted) {
    return { surface: found?.surface ?? null, toolNames: [], errors: [], unregister() {} }
  }

  const controller = new AbortController()
  options.signal?.addEventListener('abort', () => controller.abort(), { signal: controller.signal })
  const executor = createExecutor({ ...options, adapter: options.adapter ?? createDomAdapter() })

  // Every registerTool call is made before the first await, so an abort that comes right away
  // (React's StrictMode does that) still removes all of them.
  const settled = await Promise.allSettled(
    STOREFRONT_TOOLS.map(async (tool) => {
      await found.register(tool, executor(tool), controller.signal)
      return tool.name
    }),
  )

  const toolNames: string[] = []
  const errors: unknown[] = []
  for (const outcome of settled) {
    if (outcome.status === 'fulfilled') toolNames.push(outcome.value)
    else if (!controller.signal.aborted) errors.push(outcome.reason)
  }
  if (errors.length) console.warn('[webmcp] some tools could not be registered', errors)

  return { surface: found.surface, toolNames, errors, unregister: () => controller.abort() }
}
