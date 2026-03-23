import React, { useState } from 'react'
import ReactDOM from 'react-dom/client'
import {
  RouterProvider,
  createRouter,
  createRoute,
  createRootRoute,
  Outlet
} from '@tanstack/react-router'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import './index.css'
import { ProductList } from './components/ProductList'
import { ProductDetail } from './components/ProductDetail'
import { CartProvider } from './context/CartContext'
import { CartDrawer } from './components/CartDrawer'
import { PlaygroundProvider, usePlayground } from './context/PlaygroundContext'
import { StateViewer } from './components/StateViewer' 
import { Header } from './components/Header'

// Create a client
const queryClient = new QueryClient()

function Layout() {
  const [isCartOpen, setIsCartOpen] = useState(false);
  const { strategy } = usePlayground();

  return (
    <div className="min-h-screen flex flex-col bg-gray-50 text-gray-900">
      <Header onOpenCart={() => setIsCartOpen(true)} />

      <main className="flex-1 container mx-auto px-4 py-8">
        {/* State Viewer component */}
        <StateViewer activeStrategy={strategy} /> 
        <Outlet />
      </main>

      <CartDrawer isOpen={isCartOpen} onClose={() => setIsCartOpen(false)} strategy={strategy} />
    </div>
  );
}

// Root component with Providers
function Root() {
  return (
    <CartProvider>
      <PlaygroundProvider>
        <Layout />
      </PlaygroundProvider>
    </CartProvider>
  );
}

import { LabLayout } from './lab/LabLayout'
import { ConcurrentDemo } from './lab/concurrent/ConcurrentDemo'

// ... existing imports ...

// ... existing components ...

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

const routeTree = rootRoute.addChildren([
  indexRoute,
  productRoute,
  labRoute.addChildren([
    labConcurrentRoute,
    labExternalStoreRoute,
  ]),
])

const router = createRouter({ routeTree })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>
  </React.StrictMode>,
)
