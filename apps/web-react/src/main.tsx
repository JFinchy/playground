import React, { useState } from 'react'
import ReactDOM from 'react-dom/client'
import {
  RouterProvider,
  createRouter,
  createRoute,
  createRootRoute,
  lazyRouteComponent,
  Outlet
} from '@tanstack/react-router'
import { QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import { ProductList } from './components/ProductList'
import { ProductDetail } from './components/ProductDetail'
import { CartRoot, loadStrategy } from './cart'
import { queryClient } from './lib/query-client'
import { CartDrawer } from './components/CartDrawer'
import { PlaygroundProvider } from './context/PlaygroundContext'
import { StateViewer } from './components/StateViewer'
import { Header } from './components/Header'
import { PerformanceDashboard } from './components/PerformanceDashboard'
import { initPerformanceTracker } from '@techstore/types'
import { initDevtools } from '@techstore/devtools'

initPerformanceTracker('react')
initDevtools('react')

function Layout() {
  const [isCartOpen, setIsCartOpen] = useState(false);
  // Demo internals (the live cart store) sit behind a header
  // toggle, so the storefront itself lines up with the other five apps.
  const [internalsOpen, setInternalsOpen] = useState(false);
  return (
    <div className="min-h-screen flex flex-col bg-gray-50 text-gray-900">
      <Header
        onOpenCart={() => setIsCartOpen(true)}
        internalsOpen={internalsOpen}
        onToggleInternals={() => setInternalsOpen((open) => !open)}
      />
      {internalsOpen && (
        <section id="internals" aria-label="Under the hood" className="bg-white border-b">
          <div className="container mx-auto px-4 py-4">
            <StateViewer />
          </div>
        </section>
      )}

      <main className="flex-1 container mx-auto px-4 py-8">
        <Outlet />
      </main>

      <CartDrawer isOpen={isCartOpen} onClose={() => setIsCartOpen(false)} />
      {isCartOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 transition-opacity duration-300"
          onClick={() => setIsCartOpen(false)}
        />
      )}
    </div>
  );
}

// Root component with Providers
function Root() {
  return (
    <CartRoot>
      <PlaygroundProvider>
        <Layout />
      </PlaygroundProvider>
    </CartRoot>
  );
}

import { LabLayout } from './lab/LabLayout'
import { ConcurrentDemo } from './lab/concurrent/ConcurrentDemo'
import { PaintBreakdownDemo } from './lab/paint/PaintBreakdownDemo'
import { StreamingDemo } from './lab/streaming/StreamingDemo'

// ... existing imports ...

// ... existing components ...

// Lazy: it imports a widget that blocks for 150 ms on load, which must not slow the storefront.
const LoadingMemoryDemo = lazyRouteComponent(() => import('./lab/loading/LoadingMemoryDemo'), 'LoadingMemoryDemo')

const rootRoute = createRootRoute({
  component: Root,
})

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: ProductList,
})

const productRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'product/$productId',
  component: ProductDetail,
})

const labRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'lab',
  component: LabLayout,
})

const performanceDashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: 'performance-dashboard',
  component: PerformanceDashboard,
})

import { ExternalStoreDemo } from './lab/external-store/ExternalStoreDemo'

// ... existing imports ...

// ... inside route definitions ...

const labConcurrentRoute = createRoute({
  getParentRoute: () => labRoute,
  path: 'concurrent',
  component: ConcurrentDemo,
})

const labExternalStoreRoute = createRoute({
  getParentRoute: () => labRoute,
  path: 'external-store',
  component: ExternalStoreDemo,
})

const labPaintRoute = createRoute({
  getParentRoute: () => labRoute,
  path: 'paint',
  component: PaintBreakdownDemo,
})

const labStreamingRoute = createRoute({
  getParentRoute: () => labRoute,
  path: 'streaming',
  component: StreamingDemo,
})

const labLoadingRoute = createRoute({
  getParentRoute: () => labRoute,
  path: 'loading',
  component: LoadingMemoryDemo,
})

const routeTree = rootRoute.addChildren([
  indexRoute,
  productRoute,
  performanceDashboardRoute,
  labRoute.addChildren([
    labConcurrentRoute,
    labExternalStoreRoute,
    labPaintRoute,
    labStreamingRoute,
    labLoadingRoute,
  ]),
])

const router = createRouter({ routeTree })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

// The cart store is its own chunk; fetch the selected one before rendering.
loadStrategy().then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </React.StrictMode>,
  )
})
