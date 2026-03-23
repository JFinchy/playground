import { Component, createSignal, ParentComponent } from 'solid-js';
import { Route } from '@solidjs/router';
import { ProductList } from './components/ProductList';
import { CartDrawer } from './components/CartDrawer';
import { Header } from './components/Header';
import ProductDetail from './pages/ProductDetail';

const Layout: ParentComponent = (props) => {
  const [isCartOpen, setIsCartOpen] = createSignal(false);

  return (
    <div class="min-h-screen bg-gray-50 font-sans text-gray-800">
      <Header onOpenCart={() => setIsCartOpen(true)} />
      <main class="max-w-7xl mx-auto p-4 py-6">
        {props.children}
      </main>
      <CartDrawer isOpen={isCartOpen} onClose={() => setIsCartOpen(false)} />
      
      {/* Overlay */}
      {isCartOpen() && (
        <div 
          class="fixed inset-0 bg-black/50 z-40 transition-opacity duration-300"
          onClick={() => setIsCartOpen(false)}
        />
      )}
    </div>
  );
};

const App: Component = () => {
  return (
    <>
      <Route path="/" component={Layout}>
        <Route path="/" component={ProductList} />
        <Route path="/product/:id" component={ProductDetail} />
      </Route>
    </>
  );
};

export default App;