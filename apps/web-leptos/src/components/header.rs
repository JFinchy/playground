use leptos::*;
use leptos_router::*;
use crate::state::{CartContext, CartOpen};
use gloo_timers::callback::Timeout;

#[component]
pub fn Header() -> impl IntoView {
    let ctx = use_context::<CartContext>().expect("CartContext missing");
    let CartOpen(cart_open) = use_context::<CartOpen>().expect("CartOpen missing");
    let (flash, set_flash) = create_signal(false);
    let (updates, set_updates) = create_signal(0);

    // Effect to track updates to cart count
    // `prev` is None on the effect's first run (mount): count it, but only flash
    // on real updates, like the other apps.
    create_effect(move |prev: Option<()>| {
        // We track the length.
        let _ = ctx.items.get().len();

        set_updates.update(|n| *n += 1);
        if prev.is_some() {
            set_flash.set(true);
            Timeout::new(300, move || set_flash.set(false)).forget();
        }
    });

    // Derived signal for count
    let cart_count = move || {
        ctx.items.get().iter().fold(0, |acc, item| acc + item.quantity)
    };

    view! {
        <header class=move || format!("bg-white border-b sticky top-0 z-10 transition-colors duration-300 {}", if flash.get() { "bg-yellow-200" } else { "" })>
            <div class="container mx-auto px-4 h-16 flex justify-between items-center">
                <div class="flex items-center gap-8">
                    <h1 class="text-xl font-black tracking-tight text-blue-600">
                        "TechStore " <span class="font-light text-gray-500">"Leptos"</span>
                    </h1>
                    <nav class="hidden md:flex gap-4">
                        <A href="/" class="text-sm font-medium text-gray-600 hover:text-blue-600">"Shop"</A>
                    </nav>
                </div>

                <div class="flex items-center gap-4">
                    <div class="text-[10px] text-gray-500 font-mono">
                        "Updates: " {updates}
                    </div>
                    
                    <button
                        on:click=move |_| cart_open.set(true)
                        id="open-cart"
                        aria-label="Open cart"
                        aria-labelledby="open-cart cart-count"
                        class="relative p-2 text-gray-600 hover:text-blue-600 transition-colors group"
                    >
                        <div class="relative">
                            <svg xmlns="http://www.w3.org/2000/svg" class="h-6 w-6" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z" />
                            </svg>
                            <Show when=move || { cart_count() > 0 } fallback=|| ()>
                                <span id="cart-count" class="absolute -top-2 -right-2 bg-red-600 text-white text-[10px] font-bold h-5 w-5 flex items-center justify-center rounded-full shadow-sm border-2 border-white">
                                    {cart_count}
                                </span>
                            </Show>
                        </div>
                    </button>
                </div>
            </div>
        </header>
    }
}
