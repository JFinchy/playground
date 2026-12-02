# Advanced UI Challenges & Benchmarks

This document specifies the technical design, requirements, and evaluation metrics for the advanced UI challenges implemented in the TechStore Playground. These challenges are designed to stress-test and compare different framework rendering pipelines, reactivity architectures, and data orchestration strategies.

---

## Challenge 1: The "Stock Tsunami" (High-Frequency Reactivity)

### 1. Goal
Benchmark how Virtual DOM reconciliation (React/Next) compares to fine-grained signal-based DOM patching (SolidJS/Leptos) and compiler-optimized runes (Svelte 5) when updating high-frequency data.

### 2. Requirements
* **Data Source:** A local high-frequency generator that simulates a WebSocket stream. It randomly modifies the `stock` values of 100-200 products in parallel, generating up to 100 updates per second.
* **Component Grid:** Render a grid of products showing their name, current stock, and a visual history line (or sparkline).
* **Animations:** Flash the stock level badge green (on increase) or red (on decrease) using CSS transitions.
* **Telemetry Overlay:** 
  * **Frame Rate (FPS):** Current rendering FPS using `requestAnimationFrame`.
  * **Render Lag (ms):** Measure main-thread blocking time using `requestIdleCallback` or a custom timer loop.
  * **Component Render Count:** An indicator showing how many times the overall component/grid cell function has executed.

### 3. Framework Evaluation Criteria
* **React:** Can it maintain 60 FPS without optimization? Does it require separating the stock state into individual refs or dropping down to direct `useRef` + `element.textContent` manipulation to prevent full page lag?
* **SolidJS:** Verify if the component function executes exactly *once* while only the specific `<span>` text node updates in the DOM.
* **Svelte:** Observe the compilation output of Svelte's stores/runes and measure CPU idle time during updates.
* **Leptos:** Measure the performance of Rust-based WASM reactive nodes updating the DOM directly vs. JS alternatives.

---

## Challenge 2: The "Offline-First Sync Engine" (Async State Orchestration)

### 1. Goal
Compare how different client state caches (e.g., TanStack Query, native Solid stores, Svelte stores) manage offline queues, mutation sequencing, and transactional conflict resolution.

### 2. Requirements
* **Offline Toggle:** A prominent persistent navigation bar utility to toggle the network state from "Online" to "Offline" (simulating connection loss).
* **Offline Mutations:** When offline, the user can add items to the cart, delete items, update quantities, and apply promo codes.
* **IndexedDB / LocalStorage Queue:** Mutations must be safely persisted in sequential order to an offline queue (using `idb` or local storage).
* **The Online Re-sync (Draining the Queue):**
  * When network state is toggled back to "Online", the queue must process in order.
  * Individual item states must transitions from `Synced` $\rightarrow$ `Offline Pending` $\rightarrow$ `Syncing` $\rightarrow$ `Completed` (or `Failed`).
* **Conflict Resolution Strategy:**
  * If a product's database stock is depleted while the user was offline, display a clear, non-blocking modal alerting the user of the correction (rollback quantity or remove from cart).
  * If a price changes on the server, show a notification and prompt approval for the updated total.

### 3. Framework Evaluation Criteria
* **React + TanStack Query:** Leverage TanStack Query's offline cache persistors and mutation queues. Compare manual implementation complexity against the library out-of-the-box experience.
* **Solid & Svelte:** Implement standard, reactive, lightweight state sync machines from scratch using signals/stores.
* **Next.js (Server Actions):** Contrast how server actions—which assume an active server connection—perform in an offline-first client architecture.

---

## Challenge 3: The "Dynamic PC Builder" (Deep Reactive Dependency Graphs)

### 1. Goal
Evaluate state orchestration, validation performance, and memoization of deep dependency graphs when managing complex business logic rules.

### 2. Requirements
* **Configuration Slots:** Render 5 slots: CPU, Motherboard, GPU, RAM, Power Supply.
* **Dependency Rules Engine:**
  * **Socket Match:** If a CPU slot is filled with an Intel Socket (LGA1700) processor, only motherboards supporting LGA1700 can be selected. Symmetrically, AMD AM5 CPUs limit motherboard options to AM5.
  * **Power Budget:** The Power Supply slot must have a capacity greater than or equal to the sum of the CPU TDP + GPU TDP + 100W buffer. If an item is selected that exceeds current power capacity, display a warning indicator on the Power Supply slot.
  * **Memory Type Compatibility:** DDR5 RAM requires a Motherboard that supports DDR5.
* **Calculated Pricing Grid:**
  * Base total of all selected components.
  * Combo Discount: If CPU, Motherboard, and RAM are from the same manufacturer or are bundle-eligible, deduct 10%.
  * Dynamic Tax & Final Price.

### 3. Framework Evaluation Criteria
* **React:** Test if changing a CPU selection causes re-renders across unaffected slots (e.g., GPU). Measure the effectiveness of Zustand selectors or custom `React.memo` structures to maintain isolation.
* **SolidJS:** Benchmark Solid's `createMemo` tracking graph. Verify that when CPU changes, only dependent slots (Motherboard) re-run their validation functions.
* **Svelte:** Check Svelte's compiler-driven reactivity using derived states (`$derived` or derived stores) to verify state isolation and ergonomics.

---

## Challenge 4: The "Progressive Enhancement Checkout" (SSR vs. SPAs)

### 1. Goal
Examine the performance trade-offs of Next.js Server Components, Server Actions, and progressive enhancement against client-side SPA architectures.

### 2. Requirements
* **Form Steps:** Multi-stage checkout form: Shipping Address $\rightarrow$ Payment Details $\rightarrow$ Review & Submit.
* **Progressive Enhancement Mode (Next.js):**
  * **Without JS:** The entire checkout wizard must work *completely* without any client-side JavaScript. This requires utilizing standard HTML `<form>` tags, Next.js Server Actions, HTTP POST redirects, and server-side session cookies.
  * **With JS:** Once hydrated, the UI transitions to a rich client-side wizard with animated transitions, instant validation (Luhn algorithm credit card validation, Zip code autocomplete), and optimistic state indicator displays.
* **SPA Implementation (React/Solid/Svelte):** Implement standard, fully client-side controlled/uncontrolled forms.

### 3. Framework Evaluation Criteria
* **Next.js:** Benchmark First Contentful Paint (FCP), Time to Interactive (TTI), and JS bundle sizes delivered for form validations.
* **SPA Frameworks:** Measure bundle sizes (including form libraries like React Hook Form or Vest) against the Server-rendered Next.js alternative.

---

## Challenge 5: The "WASM Heavy Cruncher" (Multi-threaded Data Analysis)

### 1. Goal
Benchmark CPU-heavy processing of large datasets on background threads, comparing JS Web Workers with Rust-based WebAssembly (WASM).

### 2. Requirements
* **The Dataset:** Download a local compressed JSON/CSV file containing 100,000 mock sales orders.
* **Analytical Computations:**
  * Aggregate sales totals by Product Category and Month.
  * Find the top-performing 5% of products by sales velocity.
  * Run a simple linear regression to project sales trajectories for the next 3 months.
* **The Rule:** All calculations must run off the main UI thread. The interface must remain perfectly responsive (at 60 FPS) with responsive CSS hover/click states while computations are running.
* **The Implementations:**
  * **JS Web Workers:** React, Svelte, and Solid use standard JavaScript Web Workers with message-passing.
  * **WASM / Rust:** Leptos compiles native Rust math libraries (e.g., `ndarray` or raw loops) directly to WebAssembly to run either on the main thread or inside a WASM worker thread.

### 3. Framework Evaluation Criteria
* **Computing Speed:** Total duration (ms) from clicking "Compute" to rendering the analytical charts.
* **Responsiveness:** Maintain input response and CSS transition fidelity on the main thread during heavy data crunching.

---

## Challenge 6: The "Framework Performance & Web Vitals Analytics Dashboard"

### 1. Goal
Design an automated telemetry pipelines and an interactive performance comparison dashboard to measure, collect, and visualize Core Web Vitals, custom interaction metrics, and resource footprints across all comparative frontend applications.

### 2. Requirements & Architecture

#### A. Central Telemetry DB Model (`packages/db`)
Add a new database model to prisma to record metric data:
```prisma
model PerformanceMetric {
  id          String   @id @default(uuid())
  framework   String   // e.g., "react", "next", "solid", "svelte", "leptos"
  metricName  String   // e.g., "LCP", "INP", "CLS", "TTFB", "BundleSize", "FPS_StockTsunami", "RenderTime_PCBuilder"
  value       Float    // The metric value (ms, percentage, score, or bytes)
  path        String   // e.g., "/", "/product/123", "/lab"
  testSession String   // Unique ID to group a specific run/test session
  createdAt   DateTime @default(now())
}
```

#### B. Telemetry Ingestion API (`apps/api-rest` / `/api-trpc` / `/api-graphql`)
Expose an ingestion endpoint:
* `POST /api/telemetry` (REST) or `mutation logMetric` (GraphQL/tRPC) to batch-insert metrics into the SQLite database.

#### C. Live Browser Instrumentation
* Create a lightweight, framework-agnostic tracking utility (reusable package or shared lib) utilizing the `web-vitals` library and the native browser `PerformanceObserver`.
* Each application automatically initializes this tracker on startup to record and beacon:
  * **Core Web Vitals:** TTFB (Time to First Byte), FCP (First Contentful Paint), LCP (Largest Contentful Paint), CLS (Cumulative Layout Shift), and INP (Interaction to Next Paint).
  * **Bundle Footprint:** Capture `performance.getEntriesByType("resource")` sizes for JS and CSS files.
  * **Custom Action Latency:** Log duration of adding items to cart, validation of promo codes, and rendering stress-tests (e.g., Stock Tsunami FPS/lag).

#### D. Automated Performance Audits (Playwright + Lighthouse)
* Create a CLI-based script (`scripts/run-audits.ts`) that runs a headless Playwright browser to:
  1. Boot up and target each frontend app port (e.g., React on 3000, Solid on 3001, Svelte on 3002).
  2. Perform realistic user sessions: scrolling, searching items, configuring the PC Builder, and triggering the Stock Tsunami.
  3. Extract core performance metrics via CDPs (Chrome DevTools Protocols) or the web-vitals API.
  4. Query local bundle sizes.
  5. Post all aggregated metrics back to the telemetry DB under a unified `testSession` identifier.

#### E. The Analytics Comparison Dashboard (Visualizing the Truth)
Create a beautiful Admin Performance Dashboard page accessible via a dedicated route/tab (e.g., `/performance-dashboard`):
* **Comparative Multi-Bar Charts:** Render clear, responsive SVG-based charts or charts using lightweight charting libraries to display side-by-side metric bars comparing React vs. Next vs. Solid vs. Svelte vs. Leptos.
* **Filter Slices:** Toggle by page path (e.g., `/products`, `/cart`, `/builder`), metric type, or specific test sessions (e.g., "Live Users" vs "Lighthouse Audit").
* **Scorecards:** Render modern, high-contrast scorecards that grade each framework on overall bundle footprint, reactivity efficiency (during the Stock Tsunami), and rendering speed.

### 3. Framework Evaluation Criteria
* **Charting Complexity:** Can the dashboard render fully responsive, performant charts without bloating the page's own performance footprint?
* **Ingestion Integrity:** Ensure logging events do not block the thread or trigger performance penalties themselves (e.g., use `navigator.sendBeacon` or async request scheduling).

