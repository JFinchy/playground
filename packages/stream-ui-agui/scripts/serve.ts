/** `pnpm serve`: replay the fixtures on PORT (default 3800) at recorded speed, or SPEED times it. */
import { FIXTURES, createAgUiServer } from '../src/server'

const server = await createAgUiServer({
  port: Number(process.env.PORT ?? 3800),
  speed: Number(process.env.SPEED ?? 1),
  onInteraction: (interaction) => console.log('interaction', JSON.stringify(interaction)),
  onRunEnd: (runId, how) => console.log('run', runId, how),
})
console.log(`AG-UI replay server: POST a RunAgentInput to ${server.url}/fixtures/{${FIXTURES.join(',')}}`)
for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => void server.close())
