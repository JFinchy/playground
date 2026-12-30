import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createManualClock, createStreamUi, replay, type Recording } from '../src/index'

const recording: Recording = {
  name: 'sample',
  description: 'three chunks',
  chunks: [
    { at: 10, data: '{"op":"add","id":"t",' },
    { at: 30, data: '"type":"text","props":{"text":"hi"}}\n' },
    { at: 30, data: '{"op":"append","id":"t","prop":"text","value":"!"}' },
  ],
}

function spy() {
  const seen: string[] = []
  return { seen, push: (chunk: string) => seen.push(chunk), end: () => seen.push('<end>') }
}

test('chunks arrive at their recorded times, then the stream ends', async () => {
  const clock = createManualClock()
  const sink = spy()
  const playback = replay(recording, sink, { clock })

  clock.advance(9)
  assert.equal(sink.seen.length, 0)
  clock.advance(1)
  assert.equal(sink.seen.length, 1)
  clock.advance(19)
  assert.equal(sink.seen.length, 1)
  clock.advance(1)
  assert.deepEqual(sink.seen, [...recording.chunks.map((c) => c.data), '<end>'])
  assert.equal(await playback.done, 'completed')
})

test('speed scales the timing, and Infinity removes it', () => {
  const clock = createManualClock()
  const fast = spy()
  replay(recording, fast, { clock, speed: 2 })
  clock.advance(15)
  assert.equal(fast.seen.length, 4)

  const instant = spy()
  replay(recording, instant, { clock, speed: Infinity })
  clock.advance(0)
  assert.equal(instant.seen.length, 4)
})

test('cancel stops delivery and resolves as cancelled', async () => {
  const clock = createManualClock()
  const sink = spy()
  const playback = replay(recording, sink, { clock })
  clock.advance(10)
  playback.cancel()
  clock.advance(1000)
  assert.equal(sink.seen.length, 1)
  assert.equal(await playback.done, 'cancelled')
})

test('cancelling from inside the sink stops at that chunk', async () => {
  const clock = createManualClock()
  const sink = spy()
  const playback = replay(recording, { push: (chunk) => (sink.push(chunk), playback.cancel()), end: sink.end }, { clock })
  clock.runAll()
  assert.equal(sink.seen.length, 1)
  assert.equal(await playback.done, 'cancelled')
})

test('a sink that throws rejects the playback', async () => {
  const clock = createManualClock()
  const playback = replay(
    recording,
    {
      push: () => {
        throw new Error('boom')
      },
      end: () => {},
    },
    { clock },
  )
  clock.runAll()
  await assert.rejects(playback.done, /boom/)
})

test('an empty recording just ends', async () => {
  const clock = createManualClock()
  const sink = spy()
  const playback = replay({ name: 'none', description: '', chunks: [] }, sink, { clock })
  clock.runAll()
  assert.deepEqual(sink.seen, ['<end>'])
  assert.equal(await playback.done, 'completed')
})

test('replaying into a parser gives the same tree on every run', () => {
  const run = () => {
    const clock = createManualClock()
    const ui = createStreamUi()
    const revisions: [number, number][] = []
    ui.subscribe((update) => revisions.push([clock.now(), update.revision]))
    replay(recording, ui, { clock })
    clock.runAll()
    return { snapshot: ui.getSnapshot(), revisions }
  }
  assert.deepEqual(run(), run())
  assert.equal(run().snapshot.status, 'done')
})

test('the default clock is the real one', async () => {
  const sink = spy()
  assert.equal(await replay(recording, sink, { speed: 100 }).done, 'completed')
  assert.equal(sink.seen.length, 4)
})
