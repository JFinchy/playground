import { confirmWithDialog, type ConfirmationRequest } from './confirm'
import { matchesSchema } from './schema'
import type { ToolDefinition, ToolName } from './tools'
import { StorefrontError, type StorefrontAdapter } from './types'

export interface ExecutorOptions {
  adapter: StorefrontAdapter
  /** Tools to confirm with the user in addition to every consequential one. */
  confirm?: readonly ToolName[]
  /** Replace the built-in dialog. Anything but `true` counts as no. */
  requestConfirmation?: (request: ConfirmationRequest, signal?: AbortSignal) => boolean | Promise<boolean>
}

export type ToolResult = Record<string, unknown> & { ok: boolean; error?: string }

const failure = (error: string): ToolResult => ({ ok: false, error })
const CANCELLED = 'The call was cancelled.'

/**
 * Wraps a tool definition as the callback a browser invokes: check the input, wait for earlier
 * calls (they drive one page), ask the user if need be, run. It never rejects, because browsers
 * replace a thrown message with a generic one and the agent would not learn what was wrong.
 */
export function createExecutor({ adapter, confirm = [], requestConfirmation = confirmWithDialog }: ExecutorOptions) {
  let queue: Promise<unknown> = Promise.resolve()

  return (tool: ToolDefinition) =>
    (input: unknown = {}, options?: { signal?: AbortSignal }): Promise<ToolResult> => {
      // Chrome before 153 passes no options.
      const signal = options?.signal
      const invalid = matchesSchema(tool.inputSchema, input)
      if (invalid) return Promise.resolve(failure(invalid))
      const args = { ...(input as Record<string, unknown>) }

      /** Whether the user said yes to this call. */
      const confirmed = async () => {
        const message = (await tool.confirmation?.(adapter, args, signal)) ?? `Allow “${tool.title}”?`
        let answer: unknown = false
        try {
          answer = await requestConfirmation({ tool: tool.name, title: tool.title, message }, signal)
        } catch (error) {
          console.warn('[webmcp] the confirmation prompt failed', error)
        }
        return answer === true
      }

      const run = async (): Promise<ToolResult> => {
        if (signal?.aborted) return failure(CANCELLED)
        try {
          if (tool.effect === 'consequential' || (confirm as readonly string[]).includes(tool.name)) {
            const yes = await confirmed()
            if (signal?.aborted) return failure(CANCELLED)
            if (!yes) return failure('The user did not confirm this action.')
          }
          return { ok: true, ...(await tool.run(adapter, args, signal)) }
        } catch (error) {
          if (signal?.aborted) return failure(CANCELLED)
          if (error instanceof StorefrontError) return failure(error.message)
          console.warn(`[webmcp] ${tool.name} failed`, error)
          return failure('The action failed.')
        }
      }

      const next = queue.then(run)
      queue = next
      return next
    }
}
