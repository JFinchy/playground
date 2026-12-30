/** Traps an Elixir port can fall into that the shared cases do not set. */
import type { Case } from '../../stream-ui-leptos/test/cases'

const line = (op: object) => JSON.stringify(op) + '\n'
const lines = (name: string, ...all: string[]): Case => ({ name, steps: [{ push: all.map((text) => text + '\n').join('') }, { end: 'done' }] })
const add = (id: string, type: string, props: object = {}) => line({ op: 'add', id, type, props })

export function elixirCases(): Case[] {
  // In most regular expression engines `$` also matches before a final newline.
  const newlines: Case = {
    name: 'a trailing newline is part of the value',
    steps: [
      {
        push:
          line({ op: 'screen', v: 1, id: 's\n' }) +
          add('a\n', 'text') +
          add('p', 'product', { currency: 'USD\n', image: 'https://example.com/a.png\n' }) +
          add('i', 'image', { src: 'data:image/png;base64,AA\n' }) +
          add('j', 'image', { src: '/a.png\n' }),
      },
    ],
  }
  // The TypeScript store tells its shared empty array from one the stream sent.
  const empties: Case = {
    name: 'null, then empty, then null again, for every array prop',
    steps: ['items', 'columns', 'rows', 'options'].flatMap((prop, i) => {
      const id = `e${i}`
      const type = prop === 'items' ? 'list' : prop === 'options' ? 'select' : 'table'
      const set = (value: unknown) => ({ push: line({ op: 'set', id, props: { [prop]: value } }) })
      return [{ push: add(id, type) }, set(null), set([]), set([]), set(null), set(null), { push: line({ op: 'append', id, prop, value: [] }) }]
    }),
  }
  const texts: Case = {
    name: 'strings that do not change',
    steps: [
      { push: add('t', 'text', { text: 'same' }) },
      { push: line({ op: 'append', id: 't', prop: 'text', value: '' }) },
      { push: line({ op: 'set', id: 't', props: { text: 'same', tone: 'default' } }) },
    ],
  }
  const props = (text: string) => `{"op":"add","id":"k","type":"text","props":{${text}}}`
  return [
    newlines,
    empties,
    texts,
    lines('keys that are array indices come first', props('"b":1,"4294967294":1,"4294967295":1,"00":1,"7":1,"-1":1,"1.5":1,"a":1,"0":1')),
    lines('a repeated key keeps its first place', props('"z":1,"y":2,"z":3'), '{"op":"remove","op":"add","id":"d","type":"text"}'),
    lines(
      'numbers at the edges',
      '{"op":"add","id":"n","type":"slider","props":{"min":-1e400,"max":1e400,"step":1e-400,"value":1.0}}',
      '{"op":"add","id":"g","type":"layout","props":{"columns":2.0}}',
      '{"op":"set","id":"g","props":{"columns":2.5}}',
      '{"op":"set","id":"g","props":{"columns":3e0}}',
      `{"op":"add","id":"m","type":"metric","props":{"value":${'9'.repeat(400)}}}`,
      `{"op":"set","id":"m","props":{"value":0.${'0'.repeat(400)}1}}`,
      '{"op":"set","id":"m","props":{"value":9007199254740993}}',
      '{"op":"set","id":"m","props":{"value":0e999999999}}',
      '{"op":"set","id":"m","props":{"value":-0}}',
      '{"op":"set","id":"m","props":{"value":-1.5E-7}}',
      '{"op":"screen","v":1e999}',
    ),
    {
      name: 'a choice equal to what is shown still wins later',
      steps: [
        { push: add('s', 'slider', { value: 5 }) + add('c', 'select', { options: ['a', 'b'], value: 'a' }) },
        { setValue: ['s', 5] },
        { setValue: ['c', 'a'] },
        { push: line({ op: 'set', id: 's', props: { value: 9 } }) + line({ op: 'set', id: 'c', props: { value: 'b' } }) },
      ],
    },
  ]
}
