use crate::api::get_products;
use crate::state::CartContext;
use leptos::*;
use leptos_router::{use_query_map, A};

/// ASCII decimal digits with an optional fraction, matching the JS and Phoenix
/// parsers. Parsing only the integer part floors fractions and caps huge input.
fn scaled_product_count(raw: &str) -> Option<usize> {
    let (whole, fraction) = raw
        .split_once('.')
        .map_or((raw, None), |(whole, fraction)| (whole, Some(fraction)));
    if whole.is_empty() || !whole.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    if fraction
        .is_some_and(|part| part.is_empty() || !part.bytes().all(|byte| byte.is_ascii_digit()))
    {
        return None;
    }
    Some(whole.parse::<usize>().unwrap_or(usize::MAX).min(5_000))
}

#[component]
pub fn ProductList() -> impl IntoView {
    let ctx = use_context::<CartContext>().expect("CartContext missing");
    let query = use_query_map();
    let count = move || {
        query
            .get()
            .get("count")
            .and_then(|value| scaled_product_count(&value))
    };
    let products = create_resource(count, |count| async move {
        get_products().await.map(|data| match count {
            Some(target) if !data.is_empty() => (0..target)
                .map(|index| data[index % data.len()].clone())
                .collect(),
            _ => data,
        })
    });

    view! {
        <div class="grid grid-cols-1 md:grid-cols-3 lg:grid-cols-4 gap-6">
            <Suspense fallback=move || view! { <p class="p-4 text-center col-span-full">"Loading products..."</p> }>
                {move || products.get().map(|result| match result {
                    Err(_) => view! {
                        <p class="p-4 text-center text-red-600 col-span-full">"Error loading products. Is the API running?"</p>
                    }.into_view(),
                    Ok(data) => {
                        let cards = data.into_iter().enumerate().collect::<Vec<_>>();
                        view! {
                        <h2 class="sr-only">"Products"</h2>
                        <For
                            each=move || cards.clone()
                            key=|(index, _)| *index
                            children=move |(_, product)| {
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
                        }.into_view()
                    },
                })}
            </Suspense>
        </div>
    }
}

#[cfg(test)]
mod tests {
    use super::scaled_product_count;

    #[test]
    fn count_parser_matches_the_shared_decimal_grammar() {
        assert_eq!(scaled_product_count("02.9"), Some(2));
        assert_eq!(scaled_product_count("0.9"), Some(0));
        assert_eq!(scaled_product_count("999999999"), Some(5_000));
        for invalid in [
            "", "  ", "-0", "+5", ".5", "1.", "0x10", "1e3", "1.2.3", "5.5\n",
        ] {
            assert_eq!(scaled_product_count(invalid), None, "{invalid:?}");
        }
    }
}
