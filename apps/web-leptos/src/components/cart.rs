use leptos::*;
use crate::state::{CartContext, PromoStatus};

#[component]
pub fn Cart() -> impl IntoView {
    let ctx = use_context::<CartContext>().expect("CartContext missing");
    let (promo_input, set_promo_input) = create_signal(String::new());

    let total = move || {
        ctx.items.get().iter().fold(0.0, |acc, i| acc + i.product.price * i.quantity as f64)
    };

    let apply_promo = move |_| {
        let code = promo_input.get();
        let set_status = ctx.set_promo_status;
        let set_promo = ctx.set_promo_code;
        let set_discount = ctx.set_discount;
        let current_total = total();

        spawn_local(async move {
            set_status.set(PromoStatus::Validating);
            gloo_timers::future::TimeoutFuture::new(1000).await;

            if code.to_uppercase() == "SAVE10" {
                set_promo.set(Some("SAVE10".to_string()));
                set_discount.set(current_total * 0.1);
                set_status.set(PromoStatus::Valid);
            } else if code.to_uppercase() == "MINUS20" {
                set_promo.set(Some("MINUS20".to_string()));
                set_discount.set(20.0);
                set_status.set(PromoStatus::Valid);
            } else {
                set_promo.set(None);
                set_discount.set(0.0);
                set_status.set(PromoStatus::Invalid);
            }
        });
    };

    let format_time = move |seconds: u32| {
        let m = seconds / 60;
        let s = seconds % 60;
        format!("{:02}:{:02}", m, s)
    };

    view! {
        <div class="bg-white rounded-xl shadow-sm border border-gray-200 p-6 sticky top-6">
            <div class="flex justify-between items-center mb-6">
                <h2 class="text-xl font-bold text-gray-900">"Your Cart"</h2>
                <button 
                    class="text-sm text-red-600 hover:text-red-800"
                    on:click=move |_| ctx.clear_cart()
                >
                    "Clear"
                </button>
            </div>

            <Show when=move || ctx.seconds_remaining.get().is_some() fallback=|| ()>
                <div class="bg-orange-100 text-orange-800 p-2 text-center font-bold text-sm mb-4 rounded">
                    "Time Remaining: " {move || format_time(ctx.seconds_remaining.get().unwrap_or(0))}
                </div>
            </Show>

            <div class="space-y-4 mb-6">
                <Show when=move || !ctx.items.get().is_empty() fallback=|| view! { <p class="text-gray-500 text-center py-8">"Your cart is empty"</p> }>
                    <For
                        each=move || ctx.items.get()
                        key=|item| item.id.clone()
                        children=move |item| {
                            let pid = item.product_id.clone();
                            view! {
                                <div class="flex justify-between items-center pb-4 border-b border-gray-100 last:border-0">
                                    <div>
                                        <h3 class="font-medium text-gray-900">{item.product.name}</h3>
                                        <p class="text-sm text-gray-500">
                                            "$" {item.product.price} " x " {item.quantity}
                                        </p>
                                    </div>
                                    <div class="flex items-center gap-4">
                                        <span class="font-bold text-gray-900">
                                            "$" {format!("{:.2}", item.product.price * item.quantity as f64)}
                                        </span>
                                        <button 
                                            class="text-gray-400 hover:text-red-500"
                                            on:click=move |_| ctx.remove_item(pid.clone())
                                        >
                                            "×"
                                        </button>
                                    </div>
                                </div>
                            }
                        }
                    />
                </Show>
            </div>

            <Show when=move || !ctx.items.get().is_empty() fallback=|| ()>
                <div class="mb-6 p-3 bg-gray-50 rounded border border-gray-100">
                    <Show when=move || ctx.promo_code.get().is_some() fallback=move || view! {
                        <div class="flex gap-2">
                            <input 
                                type="text"
                                placeholder="Promo Code"
                                class="flex-1 border border-gray-300 rounded px-2 py-1 text-sm"
                                on:input=move |ev| set_promo_input.set(event_target_value(&ev))
                                prop:value=promo_input
                            />
                            <button 
                                class="bg-gray-800 text-white px-3 py-1 rounded text-sm disabled:opacity-50"
                                disabled=move || ctx.promo_status.get() == PromoStatus::Validating
                                on:click=apply_promo
                            >
                                {move || if ctx.promo_status.get() == PromoStatus::Validating { "..." } else { "Apply" }}
                            </button>
                        </div>
                        <Show when=move || ctx.promo_status.get() == PromoStatus::Invalid fallback=|| ()>
                            <p class="text-red-500 text-xs mt-1">"Invalid code"</p>
                        </Show>
                    }>
                        <div class="flex justify-between items-center">
                            <span class="text-green-600 font-medium text-sm">"Code " {move || ctx.promo_code.get().unwrap()} " applied!"</span>
                            <button 
                                class="text-red-500 text-xs underline"
                                on:click=move |_| {
                                    ctx.set_promo_code.set(None);
                                    ctx.set_discount.set(0.0);
                                    ctx.set_promo_status.set(PromoStatus::Idle);
                                }
                            >
                                "Remove"
                            </button>
                        </div>
                    </Show>
                </div>
            </Show>

            <div class="space-y-2 border-t border-gray-200 pt-4">
                <div class="flex justify-between text-gray-600">
                    <span>"Subtotal"</span>
                    <span>"$" {move || format!("{:.2}", total())}</span>
                </div>
                <Show when=move || { ctx.discount.get() > 0.0 } fallback=|| ()>
                    <div class="flex justify-between text-green-600">
                        <span>"Discount"</span>
                        <span>"-$" {move || format!("{:.2}", ctx.discount.get())}</span>
                    </div>
                </Show>
                <div class="flex justify-between text-xl font-bold text-gray-900 pt-2">
                    <span>"Total"</span>
                    <span>"$" {move || format!("{:.2}", total() - ctx.discount.get())}</span>
                </div>
                <button class="w-full bg-blue-600 text-white py-3 rounded-lg font-bold hover:bg-blue-700 transition-colors mt-4">
                    "Checkout"
                </button>
            </div>
        </div>
    }
}
