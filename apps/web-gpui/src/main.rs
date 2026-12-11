//! TechStore GPUI: the storefront drawn by GPUI into a canvas, as WebAssembly.
//! Web-only: build with `trunk serve` (see README). The host target compiles
//! to a stub so `cargo check` without `--target` still works.

#![cfg_attr(target_family = "wasm", no_main)]

#[cfg(target_family = "wasm")]
mod api;
#[cfg(target_family = "wasm")]
mod cart;
#[cfg(target_family = "wasm")]
mod storefront;
#[cfg(target_family = "wasm")]
mod web;

#[cfg(target_family = "wasm")]
#[wasm_bindgen::prelude::wasm_bindgen(start)]
pub fn start() {
    gpui_platform::web_init();
    storefront::run();
}

#[cfg(not(target_family = "wasm"))]
fn main() {
    eprintln!("web-gpui only targets the browser: run `trunk serve` in apps/web-gpui.");
}
