# Project Roadmap: TechStore Playground

## Phase 1: Foundation (Monorepo Setup)
- [x] **Init:** Initialize Turborepo with `pnpm`.
- [x] **Shared Libs:**
    -   `packages/db`: Setup Prisma with SQLite. Define `Product`, `Cart`, `Order` models.
    -   `packages/types`: Define Zod schemas for shared validation.
    -   `packages/ui`: Basic shared tokens (optional, keeping styling mostly app-specific).

## Phase 2: Backend Implementation (The API Layer)
- [x] **REST API (`apps/api-rest`):**
    -   Implement CRUD for Products/Cart.
    -   Generate OpenAPI spec.
- [x] **tRPC API (`apps/api-trpc`):**
    -   Implement same routers.
    -   Export AppRouter type for consumers.
- [x] **GraphQL API (`apps/api-graphql`):**
    -   Define Schema (Pothos).
    -   Implement Resolvers.
- [ ] **Seeding:** Create a robust seed script to populate the DB with 100+ mock products.

## Phase 3: The Core Frontend (React Playground)
- [x] **Scaffold:** Vite + React + Tailwind.
- [x] **The Adapter:** Create `useApi` hook that abstracts the backend client.
- [x] **Feature: Product Feed:**
    -   Implement Infinite Scroll (Simulated via basic list for now).
    -   [ ] Implement Filter/Sort.
- [x] **Feature: Shopping Cart:**
    -   Impl: Context Version.
    -   Impl: Zustand Version.
    -   Impl: TanStack Query Version.
- [x] **The Lab:**
    -   Create "Concurrent Mode" demo page.
    -   Create "External Store" demo page.
- [x] **The Gauntlet (Advanced State):**
    -   Persistence (LocalStorage).
    -   Promo Codes (Async).
    -   Checkout Timer (Performance/Re-render test).
    -   Optimistic Updates.

## Phase 4: Comparative Frontends (Feature Parity)
The goal is to implement "The Gauntlet" features in other frameworks to compare performance and DX.

### SolidJS App (`apps/web-solid`)
- [ ] **Routing:** Add `/product/:id` detail page.
- [ ] **State:** Implement Cart Store with Signals/Store.
- [ ] **The Gauntlet:**
    -   **Timer/Header:** Demonstrate how Signals update the DOM *without* re-rendering the component (vs React).
    -   **Persistence:** `createEffect` sync.
    -   **Resources:** Async promo code validation.

### Next.js App (`apps/web-next`)
- [ ] **Routing:** Add `/product/[id]` Server Component.
- [ ] **State:**
    -   **Server Actions:** Handle Cart/Promo logic on the server? Or keep client-side for comparison? (Likely mix: Server Action for Promo validation).
    -   **Optimistic UI:** Use `useOptimistic` hook for "Add to Cart".
- [ ] **The Gauntlet:**
    -   Compare `useOptimistic` vs TanStack Query.

### SvelteKit App (`apps/web-svelte`)
- [ ] **Routing:** Add `/product/[id]` route.
- [ ] **State:** Use Svelte Stores (or Runes if upgrading to Svelte 5).
- [ ] **The Gauntlet:**
    -   **Derived Stores:** Implement "Cart Count" and "Total" as derived stores.
    -   **Auto-subscription:** Show how Svelte handles store subscriptions automatically (`$store`).
    -   **Timer:** Demonstrate performance.

### Phoenix App (`apps/web-phoenix`)
- [x] **Scaffold:** Phoenix 1.8 + LiveView 1.2, Ecto mapped onto the existing Prisma SQLite file (no migration — schemas point at the `Product` table with its camelCase columns).
- [x] **Routing:** `/`, `/product/:id`, `/lab`.
- [x] **State:** Cart lives in the LiveView process. No client store, no localStorage.
- [x] **The Gauntlet:**
    -   Checkout timer via `Process.send_after` — ticks without re-rendering the page.
    -   Promo codes via an async `Task` messaging back into the LiveView.
    -   `/lab` demonstrates LiveView Streams and documents the diff-vs-re-render contrast against React Context.
- [ ] **Cart persistence across reloads** (currently resets — the honest trade-off of server-held state).

## Phase 5: The Agent Interface (`apps/mcp-techstore`)
A consumer that isn't a browser. Same domain, exposed as tool schemas for an LLM.

- [x] **Phase 1 — Tools:**
    -   11 tools over Streamable HTTP (stateless transport, fresh server per request).
    -   The REST/tRPC/GraphQL adapter switch as a `backend` tool argument.
    -   `compare_backends` — fetches over all three, reports latency, payload size, and agreement.
    -   Cart as an opaque `bsk_<uuid>` handle, since MCP has no session.
    -   `GET /trace` — raw JSON-RPC frames in both directions, for watching the protocol.
    -   `scripts/smoke.ts` — end-to-end test driving a real MCP client.
- [ ] **Phase 2 — Resources:** Prisma schema, GraphQL SDL (live introspection), OpenAPI document, and tRPC router served as readable MCP resources.
- [ ] **Phase 3 — MCP Apps:** a `ui://` cart panel rendered as an interactive sandboxed iframe inside the conversation.
- [ ] **Stretch:** `apps/api-mcp` — the same protocol placed as a *peer backend* talking straight to Prisma, to compare against this consumer-side placement.

## Phase 6: Documentation & Polish
- [ ] **Usage Guide:** How to run/switch apps.
- [ ] **Comparison Report:** Markdown file documenting the bundle sizes and dev experience differences.
