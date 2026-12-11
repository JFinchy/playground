//! The little browser glue GPUI does not cover: localStorage, the URL, a
//! performance mark for the first frame, and a read-only hook for scripts.
//! Everything on screen is drawn by GPUI into one canvas.

use std::cell::Cell;

use wasm_bindgen::prelude::*;

thread_local! {
    static CART_COUNT: Cell<u32> = const { Cell::new(0) };
    static PRODUCT_COUNT: Cell<u32> = const { Cell::new(0) };
}

fn window() -> Option<web_sys::Window> {
    web_sys::window()
}

pub fn storage_get(key: &str) -> Option<String> {
    window()?.local_storage().ok()??.get_item(key).ok()?
}

pub fn storage_set(key: &str, value: &str) {
    if let Some(storage) = window().and_then(|w| w.local_storage().ok().flatten()) {
        let _ = storage.set_item(key, value);
    }
}

pub fn pathname() -> String {
    window()
        .and_then(|w| w.location().pathname().ok())
        .unwrap_or_else(|| "/".into())
}

pub fn push_path(path: &str) {
    if pathname() == path {
        return;
    }
    if let Some(history) = window().and_then(|w| w.history().ok()) {
        let _ = history.push_state_with_url(&JsValue::NULL, "", Some(path));
    }
}

/// Calls `f` on every back/forward navigation. Lives as long as the page.
pub fn on_popstate(f: impl FnMut() + 'static) {
    let Some(w) = window() else { return };
    let mut f = f;
    let closure = Closure::<dyn FnMut()>::new(move || f());
    let _ = w.add_event_listener_with_callback("popstate", closure.as_ref().unchecked_ref());
    closure.forget();
}

/// `performance.mark(name)` on the next animation frame, i.e. once the frame
/// GPUI is drawing now has been handed to the compositor.
pub fn mark_next_frame(name: &'static str) {
    let Some(w) = window() else { return };
    let closure = Closure::once_into_js(move || {
        if let Some(perf) = web_sys::window().and_then(|w| w.performance()) {
            let _ = perf.mark(name);
        }
    });
    let _ = w.request_animation_frame(closure.unchecked_ref());
}

pub fn set_cart_count(n: u32) {
    CART_COUNT.with(|c| c.set(n));
}

pub fn set_product_count(n: u32) {
    PRODUCT_COUNT.with(|c| c.set(n));
}

/// Items in the cart. There is no DOM to read it from, so measurement scripts
/// call `window.wasmBindings.cart_count()` to confirm a coordinate click landed.
#[wasm_bindgen]
pub fn cart_count() -> u32 {
    CART_COUNT.with(|c| c.get())
}

/// Products on the home grid (0 until the API answered).
#[wasm_bindgen]
pub fn product_count() -> u32 {
    PRODUCT_COUNT.with(|c| c.get())
}
