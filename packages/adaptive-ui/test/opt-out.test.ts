// The storage contract of opting out. The paths here never start observing, so a stand-in
// for the root element is enough; the browser tests cover the rest.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { OPT_OUT_KEY, STORAGE_KEY, createAdaptive } from '../src/adaptive'

function memory(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial))
  const writes: string[] = []
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      writes.push(key)
      data.set(key, value)
    },
    removeItem: (key: string) => void data.delete(key),
  } as unknown as Storage
  return { storage, writes, contents: () => Object.fromEntries(data) }
}

const root = () =>
  ({
    ownerDocument: { defaultView: { addEventListener: () => {}, removeEventListener: () => {} } },
    setAttribute: () => assert.fail('nothing may be applied'),
    removeAttribute: () => {},
  }) as unknown as HTMLElement

test('a host that passes enabled: false stores nothing, not even a flag', () => {
  const state = memory({ [STORAGE_KEY]: 'left over' })
  const flag = memory()
  const adaptive = createAdaptive({ enabled: false, root: root(), storage: state.storage, optOutStorage: flag.storage })
  adaptive.navigate()
  assert.equal(adaptive.enabled, false)
  assert.deepEqual([state.contents(), flag.contents()], [{}, {}])
  assert.deepEqual([...state.writes, ...flag.writes], [])
})

test('the remembered opt-out wins over enabled: true and clears stored state', () => {
  const state = memory({ [STORAGE_KEY]: 'left over' })
  const flag = memory({ [OPT_OUT_KEY]: '1' })
  const adaptive = createAdaptive({ enabled: true, root: root(), storage: state.storage, optOutStorage: flag.storage })
  assert.equal(adaptive.enabled, false)
  assert.deepEqual(state.contents(), {})
  assert.deepEqual(flag.contents(), { [OPT_OUT_KEY]: '1' })
})

test('opting out is remembered even when the host had already turned it off', () => {
  const flag = memory()
  const adaptive = createAdaptive({ enabled: false, root: root(), storage: null, optOutStorage: flag.storage })
  adaptive.setEnabled(false)
  assert.deepEqual(flag.contents(), { [OPT_OUT_KEY]: '1' })
})

test('blocked storage does not throw', () => {
  const blocked = () => {
    throw new Error('blocked')
  }
  const storage = { getItem: blocked, setItem: blocked, removeItem: blocked } as unknown as Storage
  const adaptive = createAdaptive({ enabled: false, root: root(), storage, optOutStorage: storage })
  adaptive.setEnabled(false)
  assert.equal(adaptive.enabled, false)
})
