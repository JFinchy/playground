import { Route } from '@solidjs/router';
import { ProductList } from './components/ProductList';
import { Cart } from './components/Cart';
import { Header } from './components/Header';
import ProductDetail from './pages/ProductDetail';
const Layout = (props) => {
    return (<div class="min-h-screen bg-gray-50 font-sans text-gray-800">
      <Header />
      <main class="max-w-7xl mx-auto p-4 py-6 grid grid-cols-1 md:grid-cols-3 gap-6">
        <div class="md:col-span-2">
          {props.children}
        </div>
        <div class="md:col-span-1">
          <Cart />
        </div>
      </main>
    </div>);
};
const App = () => {
    return (<>
      <Route path="/" component={Layout}>
        <Route path="/" component={ProductList}/>
        <Route path="/product/:id" component={ProductDetail}/>
      </Route>
    </>);
};
export default App;
