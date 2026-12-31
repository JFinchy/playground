import { STOREFRONT_TOOLS, registerStorefrontTools, type ToolName } from '../src/index'
import { installWebMcpDouble, type WebMcpDouble } from '../src/testing'
import { mountStore } from './store'

/*
 * ?api=chrome  double of Chrome's document.modelContext
 * ?api=draft   double of the draft's window.toolManager
 * ?api=none    leave the browser as it is, with no double
 * (no ?api)    the browser's own API if it has one, else the Chrome double
 * ?confirm=add_to_cart,apply_promo   ask the user before these tools act
 */

interface NativeContext {
  getTools(): Promise<{ name: string }[]>
  executeTool(tool: object, input: unknown, options?: { signal?: AbortSignal }): Promise<string | null>
}

const params = new URLSearchParams(location.search)
const api = params.get('api')
const native = (document as { modelContext?: NativeContext }).modelContext
let double: WebMcpDouble | undefined
if (api === 'chrome' || api === 'draft') {
  // Take the browser's own API out of the way, so the double asked for is what gets used.
  Object.defineProperty(document, 'modelContext', { configurable: true, value: undefined })
  double = installWebMcpDouble(window, api)
} else if (api !== 'none' && !native) {
  double = installWebMcpDouble(window, 'chrome')
}

mountStore(document.querySelector<HTMLElement>('#root')!)

const controller = new AbortController()
const confirm = (params.get('confirm')?.split(',') ?? []) as ToolName[]
const registration = registerStorefrontTools({ confirm, signal: controller.signal })

/** Call a tool the way an agent would: through the browser API, or through the double. */
async function call(name: string, input: unknown = {}, signal?: AbortSignal): Promise<unknown> {
  if (double) return double.invoke(name, input, { signal })
  if (!native) throw new Error('This browser has no WebMCP API.')
  const tool = (await native.getTools()).find((candidate) => candidate.name === name)
  if (!tool) throw new Error(`No tool named ${name}`)
  let output: string | null
  try {
    output = await native.executeTool(tool, input, { signal })
  } catch (error) {
    // Chrome before 155 takes the input as a JSON string.
    if (!(error instanceof Error && error.message.includes('parse input'))) throw error
    output = await native.executeTool(tool, JSON.stringify(input), { signal })
  }
  return JSON.parse(output ?? 'null')
}

const demo = { registration, call, double, unregister: () => controller.abort() }
declare global {
  interface Window {
    __demo: typeof demo
  }
}
window.__demo = demo

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!
const select = $<HTMLSelectElement>('#tool')
const input = $<HTMLTextAreaElement>('#input')
const output = $('#output')
const examples: Record<ToolName, object> = {
  search_products: { query: 'noise' },
  view_product: { productId: 'a1111111-0000-4000-8000-000000000001' },
  add_to_cart: { productId: 'a1111111-0000-4000-8000-000000000001', quantity: 1 },
  open_cart: {},
  apply_promo: { code: 'SAVE10' },
}

void registration.then(({ surface, toolNames }) => {
  const via = double ? 'test double' : 'this browser’s own API'
  $('#surface').textContent = surface
    ? `${toolNames.length} tools on ${surface} (${via}).`
    : 'This browser has no WebMCP API, so nothing was registered.'
  select.append(...STOREFRONT_TOOLS.filter((t) => toolNames.includes(t.name)).map((t) => new Option(t.name)))
  select.dispatchEvent(new Event('change'))
})
select.addEventListener('change', () => (input.value = JSON.stringify(examples[select.value as ToolName] ?? {})))
$('#call').addEventListener('click', () => {
  output.textContent = 'Running…'
  void Promise.resolve()
    .then(() => call(select.value, JSON.parse(input.value)))
    .then(
      (result) => (output.textContent = JSON.stringify(result, null, 2)),
      (error) => (output.textContent = String(error)),
    )
})
