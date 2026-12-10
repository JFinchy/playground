use leptos::*;
use leptos_router::*;
use crate::components::header::Header;
use crate::components::product_detail::ProductDetail;
use crate::components::product_list::ProductList;
use crate::components::cart::Cart;
use crate::state::{CartContext, CartOpen};

#[component]
pub fn App() -> impl IntoView {
    // Provide Global State
    provide_context(CartContext::new());
    provide_context(CartOpen(create_rw_signal(false)));

    view! {
        <Router>
            <div class="min-h-screen flex flex-col bg-gray-50 text-gray-900">
                <Header/>
                <main class="flex-1 container mx-auto px-4 py-8">
                    <Routes>
                        <Route path="/" view=ProductList/>
                        <Route path="/product/:id" view=ProductDetail/>
                    </Routes>
                </main>
                <Cart/>
            </div>
        </Router>
    }
}
