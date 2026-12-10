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
            <div class="min-h-screen flex flex-col bg-gray-50 text-gray-900">
                <Header/>
                <main class="flex-1 container mx-auto px-4 py-8 grid grid-cols-1 md:grid-cols-3 gap-6">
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
