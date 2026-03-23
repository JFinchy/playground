use leptos::*;
use leptos_router::*;
use crate::components::header::Header;
use crate::components::product_list::ProductList;
use crate::components::cart::Cart;
use crate::state::CartContext;

#[component]
pub fn App() -> impl IntoView {
    // Provide Global State
    provide_context(CartContext::new());

    view! {
        <Router>
            <div class="min-h-screen bg-gray-50 font-sans text-gray-800">
                <Header/>
                <main class="max-w-7xl mx-auto p-4 py-6 grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div class="md:col-span-2">
                        <Routes>
                            <Route path="/" view=ProductList/>
                            // Add ProductDetail later
                        </Routes>
                    </div>
                    <div class="md:col-span-1">
                        <Cart/>
                    </div>
                </main>
            </div>
        </Router>
    }
}
