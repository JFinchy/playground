# Product Requirement Document (PRD): TechStore Playground

## 1. Executive Summary
**TechStore Playground** is a comprehensive software engineering laboratory designed to demonstrate, compare, and benchmark diverse frontend and backend paradigms within a consistent e-commerce domain. The project serves as a reference architecture for Senior Engineers to explore state management, API strategies, styling engines, and rendering patterns.

## 2. Core Concept
A unified monorepo containing a single "source of truth" database (SQLite) accessed by multiple distinct backend services, consumed by multiple distinct frontend applications. All applications implement the exact same business logic ("TechStore E-commerce") to allow for direct Apple-to-Apple comparisons of implementation details.

## 3. Architecture Overview
**Monorepo Strategy:** Turborepo
**Database:** SQLite + Prisma (Shared)
**Types:** Shared Zod schemas for contract validation.

### 3.1 Backend Services (The Sources)
| Service | Technology | Key Highlight |
| :--- | :--- | :--- |
| `apps/api-rest` | Express + OpenAPI | Contract-first REST, Code generation. |
| `apps/api-graphql` | GraphQL Yoga + Pothos | Schema vs Code-first, Field selection efficiency. |
| `apps/api-trpc` | tRPC Standalone | End-to-End type safety without codegen. |
| `apps/api-grpc` *(planned, not built)* | Node.js + Protobuf | Binary serialization, strict contracts. |

### 3.2 Frontend Applications (The Consumers)
Styling as built (2026-12-10): every storefront renders the same page, so the framework
comparison is fair (`pnpm parity --check`, enforced in CI). That meant one utility vocabulary
everywhere: Tailwind 4, or UnoCSS's Tailwind 4 mode in Solid and Svelte. The per-app engines
originally planned here (Panda, CSS Modules, daisyUI) moved to a separate **style lab**,
which holds the framework constant and varies only the styling engine: see ROADMAP,
"Library comparisons" (#29).

| App | Framework | Styling | Key Demo |
| :--- | :--- | :--- | :--- |
| `apps/web-react` | React (Vite) | Tailwind CSS 4 | **The Lab:** `useSyncExternalStore`, `useDeferredValue`, Adapter Pattern for switching APIs. |
| `apps/web-next` | Next.js (App Dir) | Tailwind CSS 4 (Panda planned, moved to the style lab) | RSC (React Server Components), Server Actions. |
| `apps/web-solid` | Vite + Solid (SolidStart planned) | UnoCSS (`presetWind4`) | Fine-grained reactivity (Signals), compiled performance. |
| `apps/web-svelte` | SvelteKit | UnoCSS (`presetWind4`; CSS Modules planned, moved to the style lab) | Svelte Runes/Stores, compile-time reactivity. |
| `apps/web-vue` *(planned, not built)* | Vue 3 | Plain CSS | Composition API, Mutable reactivity + VDOM. |
| `apps/web-leptos` | Rust (Leptos) | Tailwind CSS 4, compiled by trunk | **The Curve Ball:** WASM-based Signals, fine-grained reactivity matching SolidJS performance but in Rust. |
| `apps/web-phoenix` | Elixir (Phoenix LiveView) | Tailwind CSS 4 (daisyUI kept for The Lab only) | **No client store at all:** cart state lives in a server process, diffed over WebSocket. The timer ticks without re-rendering the page. |

### 3.3 Agent-Facing Consumers (The Other Axis)
Every app above renders pixels for a human. This one renders *affordances for a model* — the same domain, expressed as tool schemas.

| App | Technology | Key Demo |
| :--- | :--- | :--- |
| `apps/mcp-techstore` | Model Context Protocol (JSON-RPC over Streamable HTTP) | Consumes all three APIs behind one adapter, so an agent can compare protocols at runtime. Cart state round-trips as an opaque handle because MCP has no session. Serves its own UI back into the conversation via MCP Apps. |

## 4. Key Features & User Stories

### 4.1 The "Switch" (React App Only)
- **User Story:** As a developer, I want to toggle between REST, GraphQL, and tRPC data sources at runtime to observe differences in network payloads and error handling.
- **Implementation:** Adapter Pattern wrapping data hooks.

### 4.2 Shopping Cart (State Management Showcase)
- **User Story:** As a user, I want to add items to my cart and see the count update immediately (Optimistic UI).
- **Tech Goal:** Implement the *same* cart logic 3 times in React:
    1.  **Context/Reducer:** The "Native" way.
    2.  **Zustand:** The "Atomic" way.
    3.  **TanStack Query:** The "Server State" way.
- **Next (ROADMAP, "Library comparisons"):** one store per strategy behind one `useCart()` interface,
  selectable by `?strategy=`, adding XState, Jotai, Redux Toolkit, MobX, Valtio, signals and a
  hand-rolled `useSyncExternalStore` baseline (#27); then the same framework-agnostic store across
  React, Solid, Svelte and vanilla (#28).
- **Features Implemented:**
    -   Add/Remove Items.
    -   Global Cart Count.
    -   **Persistence:** LocalStorage sync.
    -   **Promo Codes:** Async validation.
    -   **Checkout Timer:** Auto-clear on expiry.

### 4.3 The "Lab" (Advanced Patterns)
- **Concurrent Rendering:** Use `useDeferredValue` to keep a search input responsive while filtering a massive list (5k+ items).
- **Tearing Prevention:** Use `useSyncExternalStore` to subscribe to a simulated browser API (e.g., `navigator.onLine` or a WebSocket stock ticker).
- **Strict Typing:** Demonstrate how renaming a field in the backend causes:
    -   Build errors in tRPC/GraphQL apps.
    -   Runtime errors in REST apps (if not validated).

### 4.4 Advanced State Management Challenges (The Gauntlet)
Designed to expose the trade-offs between different state management paradigms.

1.  **Persistence (Surviving Reloads)**
    -   *Challenge:* The cart state must persist across page reloads.
    -   *Comparison:* **Zustand** (Middleware) vs **React Context** (Manual `useEffect`).

2.  **Promo Codes (Async & Derived State)**
    -   *Challenge:* Apply codes like `SAVE10` or `MINUS20` with simulated network latency and validation states (`idle`, `validating`, `valid`, `invalid`).
    -   *Comparison:* Handling async logic inside actions/reducers vs external mutations.

3.  **The "Performance Killer" (Checkout Timer)**
    -   *Challenge:* A 5-minute countdown timer ticks every second. If it expires, the cart clears.
    -   *Trap:* If the timer state lives in the same Context as the cart items, *every* component consuming the cart (e.g., Header, Product List) will re-render **every second**, killing performance.
    -   *Solution:* **Zustand Selectors** (subscribe only to specific slices) or **Signals** (fine-grained updates) prevent unnecessary re-renders.
    -   *Visual Proof:* The **Header** component includes a "Flash" effect that highlights whenever it re-renders.

4.  **Optimistic Updates (Server Sync)**
    -   *Challenge:* When adding an item, show it instantly in the UI while the API request is pending. If the API fails (simulated), roll it back.
    -   *Comparison:* **TanStack Query** (`onMutate` + `onError`) vs Manual State Management.

### 4.5 The Agent Consumer (MCP)
- **User Story:** As a developer, I want to drive the same store from an LLM client and feel where the seams are when the consumer has no screen and no session.
- **Tech Goals:**
    -   **The Switch, again:** the REST/tRPC/GraphQL adapter becomes a tool argument, so "fetch this over GraphQL, then REST, and compare the payloads" is a single conversation.
    -   **State without a session:** MCP has no per-connection state, so the cart is an opaque handle the *model* carries between calls. Compare against the three React cart implementations — localStorage, Zustand middleware, and Context are all unavailable.
    -   **Contracts as resources:** the Prisma schema, GraphQL SDL, OpenAPI document, and tRPC router served as readable MCP resources, so the four paradigms can be inspected side by side.
    -   **UI back into the conversation:** an MCP App (`ui://`) renders the cart as an interactive panel in a sandboxed iframe, closing the loop from agent-driven tools back to pixels.

## 5. Non-Functional Requirements
- **Performance:** All apps must score 90+ on Lighthouse (excluding deliberately heavy "Lab" pages).
- **Type Safety:** 100% TypeScript coverage in strict mode.
- **Independence:** Each app must be runnable in isolation.
