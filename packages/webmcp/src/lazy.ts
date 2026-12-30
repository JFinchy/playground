/**
 * What a storefront imports. It is only the check for the API: the tools themselves are fetched
 * when the browser has one, so everyone else downloads nothing more (with a bundler that splits).
 */
import type { RegisterOptions, Registration } from './register'

interface Host {
  document?: { modelContext?: { registerTool?: unknown } }
  toolManager?: { registerTool?: unknown }
}

/**
 * `registerStorefrontTools`, loaded on demand. Resolves `null`, having loaded nothing, where
 * there is no WebMCP API. Like it, never rejects.
 */
export async function initWebMcp(options: RegisterOptions = {}): Promise<Registration | null> {
  const host = ('window' in options ? options.window : globalThis.window) as Host | undefined
  const tools = host?.document?.modelContext ?? host?.toolManager
  if (typeof tools?.registerTool !== 'function') return null
  try {
    const { registerStorefrontTools } = await import('./register')
    return await registerStorefrontTools(options)
  } catch (error) {
    console.warn('[webmcp] could not load the tools', error)
    return null
  }
}
