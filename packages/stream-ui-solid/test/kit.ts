import * as renderer from '../src/index'

// The hand-written declarations must still describe the source.
renderer satisfies typeof import('../types')

export { createStreamUi } from '@techstore/stream-ui'
export { mountStreamUi } from '../src/index'
