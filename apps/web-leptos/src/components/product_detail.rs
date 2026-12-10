//! Same markup as web-react's ProductDetail (checked by `pnpm parity`).
use crate::api::get_product;
use crate::state::CartContext;
use leptos::*;
use leptos_router::*;

#[component]
pub fn ProductDetail() -> impl IntoView {
    let ctx = use_context::<CartContext>().expect("CartContext missing");
    let params = use_params_map();
    let id = move || params.with(|p| p.get("id").cloned().unwrap_or_default());
    let product = create_resource(id, get_product);

    view! {
        <Suspense fallback=move || view! { <div class="p-8 text-center text-gray-500">"Loading product details..."</div> }>
            {move || product.get().map(|result| match result {
                Err(_) => view! { <div class="p-8 text-center text-red-500">"Product not found"</div> }.into_view(),
                Ok(p) => {
                    let for_click = p.clone();
                    view! {
                        <div class="bg-white rounded-xl shadow-sm border border-gray-200 overflow-hidden">
                            <div class="p-6">
                                <A href="/" class="text-blue-600 hover:text-blue-800 text-sm font-medium mb-6 inline-block">
                                    "← Back to Products"
                                </A>

                                <div class="grid grid-cols-1 md:grid-cols-2 gap-8">
                                    <div class="bg-gray-100 rounded-lg aspect-square overflow-hidden">
                                        <img src=p.image.clone() alt=p.name.clone() class="w-full h-full object-cover"/>
                                    </div>

                                    <div class="flex flex-col">
                                        <h1 class="text-3xl font-black text-gray-900 mb-2">{p.name.clone()}</h1>
                                        <p class="text-2xl font-bold text-blue-600 mb-6">"$" {p.price}</p>

                                        <div class="prose prose-sm text-gray-600 mb-8">
                                            <p>{p.description.clone()}</p>
                                            <p>"Stock: " {p.stock}</p>
                                        </div>

                                        <div class="mt-auto">
                                            <div class="bg-gray-50 p-4 rounded-lg border border-gray-100 mb-4">
                                                <p class="text-sm font-medium text-gray-500 mb-2">
                                                    "Active Strategy: " <span class="text-gray-900 font-bold uppercase">"Leptos signals"</span>
                                                </p>
                                                <p class="text-xs text-gray-400">"Adding to cart updates the Leptos signals."</p>
                                            </div>

                                            <button
                                                class="w-full bg-blue-600 text-white py-3 px-6 rounded-lg font-bold text-lg hover:bg-blue-700 transition-colors active:scale-95 shadow-md hover:shadow-lg"
                                                on:click=move |_| ctx.add_item(for_click.clone())
                                            >
                                                "Add to Cart"
                                            </button>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                    }.into_view()
                }
            })}
        </Suspense>
    }
}
