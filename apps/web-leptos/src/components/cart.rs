use leptos::*;
use crate::state::{CartContext, CartOpen, PromoStatus};
use wasm_bindgen::JsCast;

/// While the cart is open: focus is inside it, the page behind is inert, Escape closes it.
/// Returns what undoes all of that and puts focus back where it was.
fn hold_focus(drawer: web_sys::Element, open: RwSignal<bool>) -> Box<dyn FnOnce()> {
    let opener = document()
        .active_element()
        .and_then(|el| el.dyn_into::<web_sys::HtmlElement>().ok());
    let mut behind = Vec::new();
    if let Some(page) = drawer.parent_element() {
        if let Ok(found) = page.query_selector_all(":scope > header, :scope > main") {
            behind.extend(
                (0..found.length())
                    .filter_map(|i| found.item(i))
                    .filter_map(|node| node.dyn_into::<web_sys::Element>().ok()),
            );
        }
    }
    for el in &behind {
        let _ = el.set_attribute("inert", "");
    }

    // Before focusing: nothing inside an inert element can take focus.
    let _ = drawer.remove_attribute("inert");
    let no_scroll = web_sys::FocusOptions::new();
    // The drawer is still sliding in: do not scroll to it.
    no_scroll.set_prevent_scroll(true);
    // The first button is Close.
    if let Ok(Some(close)) = drawer.query_selector("button") {
        if let Ok(close) = close.dyn_into::<web_sys::HtmlElement>() {
            let _ = close.focus_with_options(&no_scroll);
        }
    }
    let escape = window_event_listener(ev::keydown, move |e| {
        if e.key() == "Escape" {
            open.set(false);
        }
    });

    Box::new(move || {
        escape.remove();
        let _ = drawer.set_attribute("inert", "");
        for el in &behind {
            let _ = el.remove_attribute("inert");
        }
        if let Some(opener) = opener {
            let _ = opener.focus_with_options(&no_scroll);
        }
    })
}

#[component]
pub fn Cart() -> impl IntoView {
    let ctx = use_context::<CartContext>().expect("CartContext missing");
    let CartOpen(open) = use_context::<CartOpen>().expect("CartOpen missing");
    let (promo_input, set_promo_input) = create_signal(String::new());

    let total = move || {
        ctx.items.get().iter().fold(0.0, |acc, i| acc + i.product.price * i.quantity as f64)
    };

    let apply_promo = move |_| {
        let code = promo_input.get();
        let set_status = ctx.set_promo_status;
        let set_promo = ctx.set_promo_code;
        let set_discount = ctx.set_discount;
        let items = ctx.items;
        let status = ctx.promo_status;

        spawn_local(async move {
            set_status.set(PromoStatus::Validating);
            gloo_timers::future::TimeoutFuture::new(1000).await;
            // The reservation may have expired meanwhile, which resets the promo.
            if status.get_untracked() != PromoStatus::Validating {
                return;
            }
            let subtotal = items
                .get_untracked()
                .iter()
                .fold(0.0, |acc, i| acc + i.product.price * i.quantity as f64);
            let entered = code.trim().to_uppercase();

            if entered == "SAVE10" {
                set_promo.set(Some(entered));
                set_discount.set(subtotal * 0.1);
                set_status.set(PromoStatus::Valid);
            } else if entered == "MINUS20" {
                set_promo.set(Some(entered));
                set_discount.set(f64::min(20.0, subtotal));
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

    let drawer = create_node_ref::<html::Div>();
    create_effect(move |held: Option<Option<Box<dyn FnOnce()>>>| {
        match (open.get(), held.flatten()) {
            (true, None) => drawer
                .get_untracked()
                .map(|el| hold_focus((**el).clone().into(), open)),
            (false, Some(release)) => {
                release();
                None
            }
            (_, held) => held,
        }
    });

    // Same drawer as web-react (storefront parity is checked by `pnpm parity`).
    // `inert` starts on, and `hold_focus` takes it off while the cart is open.
    view! {
        <div
            node_ref=drawer
            role="dialog"
            aria-modal="true"
            aria-labelledby="cart-title"
            inert=""
            class=move || format!(
            "fixed inset-y-0 right-0 w-96 bg-white shadow-xl transform transition-transform duration-300 ease-in-out z-50 flex flex-col {}",
            if open.get() { "translate-x-0" } else { "translate-x-full" }
        )>
            <div class="p-4 border-b flex justify-between items-center bg-gray-50">
                <h2 id="cart-title" class="text-xl font-bold">"Shopping Cart"</h2>
                <button class="text-gray-500 hover:text-black" on:click=move |_| open.set(false)>"Close"</button>
            </div>

            <Show when=move || ctx.seconds_remaining.get().is_some() fallback=|| ()>
                <div class="bg-orange-100 text-orange-800 p-2 text-center font-bold text-sm">
                    "Time Remaining: " {move || format_time(ctx.seconds_remaining.get().unwrap_or(0))}
                </div>
            </Show>

            <div class="p-2 bg-blue-100 text-blue-800 text-xs font-mono text-center">
                "Active Strategy: " <span class="font-bold uppercase">"Leptos signals"</span>
            </div>

            <div class="flex-1 overflow-y-auto p-4">
                <Show when=move || !ctx.items.get().is_empty() fallback=|| view! { <p class="text-gray-500 text-center mt-10">"Your cart is empty."</p> }>
                    <div class="space-y-4">
                        <For
                            each=move || ctx.items.get()
                            key=|item| (item.id.clone(), item.quantity)
                            children=move |item| {
                                let pid = item.product_id.clone();
                                let label = format!("Remove {}", item.product.name);
                                view! {
                                    <div class="flex justify-between items-center border-b pb-2">
                                        <div>
                                            <p class="font-medium">{item.product.name}</p>
                                            <p class="text-sm text-gray-500">
                                                "$" {item.product.price} " x " {item.quantity}
                                            </p>
                                        </div>
                                        <div class="flex items-center gap-3">
                                            <span class="font-bold">
                                                "$" {format!("{:.2}", item.product.price * item.quantity as f64)}
                                            </span>
                                            <button
                                                class="text-gray-500 hover:text-red-600"
                                                aria-label=label
                                                on:click=move |_| ctx.remove_item(pid.clone())
                                            >
                                                "×"
                                            </button>
                                        </div>
                                    </div>
                                }
                            }
                        />
                    </div>
                </Show>
            </div>

            <div class="p-4 border-t bg-gray-50 space-y-4">
                <Show when=move || !ctx.items.get().is_empty() fallback=|| ()>
                    <div aria-live="polite" class="bg-white p-3 rounded border border-gray-200">
                        <Show when=move || ctx.promo_code.get().is_some() fallback=move || view! {
                            <div class="flex gap-2">
                                <input
                                    type="text"
                                    placeholder="Promo Code"
                                    class="flex-1 border rounded px-2 py-1 text-sm"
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
                                <p class="text-red-600 text-xs mt-1">"Invalid code"</p>
                            </Show>
                        }>
                            <div class="flex justify-between items-center">
                                <span class="text-green-700 font-medium">"Code " {move || ctx.promo_code.get().unwrap_or_default()} " applied!"</span>
                                <button
                                    class="text-red-600 text-xs underline"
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

                <div>
                    <div class="flex justify-between items-center mb-1">
                        <span class="text-gray-600">"Subtotal:"</span>
                        <span class="font-medium">"$" {move || format!("{:.2}", total())}</span>
                    </div>
                    <Show when=move || { ctx.discount.get() > 0.0 } fallback=|| ()>
                        <div class="flex justify-between items-center mb-1 text-green-700">
                            <span>"Discount:"</span>
                            <span>"-$" {move || format!("{:.2}", ctx.discount.get())}</span>
                        </div>
                    </Show>
                    <div class="flex justify-between items-center mt-2 pt-2 border-t">
                        <span class="font-bold text-lg">"Total:"</span>
                        <span class="font-bold text-xl text-green-700">"$" {move || format!("{:.2}", (total() - ctx.discount.get()).max(0.0))}</span>
                    </div>
                </div>

                <button class="w-full bg-green-700 text-white py-3 rounded-lg font-bold hover:bg-green-800">"Checkout"</button>
            </div>
        </div>
        <Show when=move || open.get() fallback=|| ()>
            <div class="fixed inset-0 bg-black/50 z-40 transition-opacity duration-300" on:click=move |_| open.set(false)></div>
        </Show>
    }
}
