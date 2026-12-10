use leptos::*;
use leptos_router::A;
use crate::api::get_products;
use crate::state::CartContext;

#[component]
pub fn ProductList() -> impl IntoView {
    let ctx = use_context::<CartContext>().expect("CartContext missing");
    let products = create_resource(|| (), |_| async move { get_products().await });

    view! {
        <div class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
            <Suspense fallback=move || view! { <p class="p-4 text-center col-span-full">"Loading products..."</p> }>
                {move || products.get().map(|result| match result {
                    Err(_) => view! {
                        <p class="p-4 text-center text-red-500 col-span-full">"Error loading products. Is the API running?"</p>
                    }.into_view(),
                    Ok(data) => view! {
                        <For
                            each=move || data.clone()
                            key=|p| p.id.clone()
                            children=move |product| {
                                let p_for_click = product.clone();
                                let href = format!("/product/{}", product.id);
                                let alt = product.name.clone();
                                view! {
                                    <div class="bg-white rounded-xl border border-gray-200 shadow-sm hover:shadow-md transition-all duration-200 overflow-hidden flex flex-col">
                                        <A href=href.clone() class="block h-48 overflow-hidden bg-gray-100 relative group">
                                            <img src={product.image} alt={alt} class="w-full h-full object-cover transform group-hover:scale-105 transition-transform duration-300" />
                                        </A>
                                        <div class="p-4 flex flex-col flex-1">
                                            <A href=href class="block">
                                                <h3 class="font-bold text-gray-900 mb-1 hover:text-blue-600 transition-colors">{product.name}</h3>
                                            </A>
                                            <p class="text-gray-500 text-sm line-clamp-2 mb-4 flex-1">{product.description}</p>
                                            <div class="flex justify-between items-center pt-2 border-t border-gray-50">
                                                <span class="font-bold text-lg text-gray-900">"$" {product.price}</span>
                                                <button 
                                                    class="bg-blue-600 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-700 transition-colors active:scale-95"
                                                    on:click=move |_| ctx.add_item(p_for_click.clone())
                                                >
                                                    "Add"
                                                </button>
                                            </div>
                                        </div>
                                    </div>
                                }
                            }
                        />
                    }.into_view(),
                })}
            </Suspense>
        </div>
    }
}
