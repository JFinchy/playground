# web-react: split entry chunk

Branch: `JFinchy/react-split`
Files changed: `apps/web-react/src/main.tsx`, `src/lib/api.ts`, `api-trpc.ts`, `api-graphql.ts`

## What to verify

The Lab, the dashboard and the tRPC and GraphQL clients now load on demand. A scripted
check passed; this is for how the first visit to each one feels, which it cannot judge.

## Steps

1. `pnpm dev`, then open http://localhost:4000.
2. Click **The Lab**, then each experiment, then **Dashboard**.
3. Back on **Shop**, set **API** to tRPC, then GraphQL.

## Pass criteria

Every page and both API choices load with no blank flash that bothers you and no
console errors.
