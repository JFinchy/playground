use leptos::*;
use crate::types::{CartItem, CartState, Product};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum PromoStatus {
    Idle,
    Validating,
    Valid,
    Invalid,
}

/// Whether the cart drawer is open. Shared by the header button and the drawer.
#[derive(Clone, Copy)]
pub struct CartOpen(pub RwSignal<bool>);

#[derive(Clone, Copy)]
pub struct CartContext {
    pub items: ReadSignal<Vec<CartItem>>,
    pub set_items: WriteSignal<Vec<CartItem>>,
    pub promo_code: ReadSignal<Option<String>>,
    pub set_promo_code: WriteSignal<Option<String>>,
    pub discount: ReadSignal<f64>,
    pub set_discount: WriteSignal<f64>,
    pub promo_status: ReadSignal<PromoStatus>,
    pub set_promo_status: WriteSignal<PromoStatus>,
    pub seconds_remaining: ReadSignal<Option<u32>>,
    pub set_seconds_remaining: WriteSignal<Option<u32>>,
    /// Whether the countdown loop is running; there is only ever one.
    ticking: StoredValue<bool>,
}

impl CartContext {
    pub fn new() -> Self {
        // Load from localStorage
        let initial_state = if let Some(window) = web_sys::window() {
            if let Ok(Some(storage)) = window.local_storage() {
                if let Ok(Some(json)) = storage.get_item("cart-leptos") {
                    if let Ok(state) = serde_json::from_str::<CartState>(&json) {
                        state
                    } else {
                        CartState { items: vec![], promo_code: None, discount: 0.0, seconds_remaining: None }
                    }
                } else {
                    CartState { items: vec![], promo_code: None, discount: 0.0, seconds_remaining: None }
                }
            } else {
                CartState { items: vec![], promo_code: None, discount: 0.0, seconds_remaining: None }
            }
        } else {
            CartState { items: vec![], promo_code: None, discount: 0.0, seconds_remaining: None }
        };

        let (items, set_items) = create_signal(initial_state.items);
        let (promo_code, set_promo_code) = create_signal(initial_state.promo_code);
        let (discount, set_discount) = create_signal(initial_state.discount);
        let (promo_status, set_promo_status) = create_signal(PromoStatus::Idle);
        let (seconds_remaining, set_seconds_remaining) = create_signal(initial_state.seconds_remaining);

        // Persistence Effect
        create_effect(move |_| {
            let state = CartState {
                items: items.get(),
                promo_code: promo_code.get(),
                discount: discount.get(),
                seconds_remaining: seconds_remaining.get(),
            };
            if let Ok(json) = serde_json::to_string(&state) {
                if let Some(window) = web_sys::window() {
                    if let Ok(Some(storage)) = window.local_storage() {
                        let _ = storage.set_item("cart-leptos", &json);
                    }
                }
            }
        });

        let context = Self {
            items, set_items,
            promo_code, set_promo_code,
            discount, set_discount,
            promo_status, set_promo_status,
            seconds_remaining, set_seconds_remaining,
            ticking: store_value(false),
        };
        // A reload mid-countdown carries on counting.
        if seconds_remaining.get_untracked().is_some() {
            context.start_ticker();
        }
        context
    }

    pub fn add_item(&self, product: Product) {
        let current_items = self.items.get();
        let mut new_items = current_items.clone();
        
        // Start timer if empty
        if new_items.is_empty() && self.seconds_remaining.get().is_none() {
            self.set_seconds_remaining.set(Some(300));
            self.start_ticker();
        }

        if let Some(existing) = new_items.iter_mut().find(|i| i.product_id == product.id) {
            existing.quantity += 1;
        } else {
            new_items.push(CartItem {
                id: uuid::Uuid::new_v4().to_string(),
                product_id: product.id.clone(),
                quantity: 1,
                product,
            });
        }
        self.set_items.set(new_items);
    }

    pub fn remove_item(&self, product_id: String) {
        let mut new_items = self.items.get();
        new_items.retain(|i| i.product_id != product_id);
        self.set_items.set(new_items);
    }

    /// Counts the reservation down and empties the cart when it runs out.
    fn start_ticker(&self) {
        if self.ticking.get_value() {
            return;
        }
        self.ticking.set_value(true);
        let cart = *self;
        spawn_local(async move {
            loop {
                gloo_timers::future::TimeoutFuture::new(1000).await;
                match cart.seconds_remaining.get_untracked() {
                    Some(seconds) if seconds > 0 => cart.set_seconds_remaining.set(Some(seconds - 1)),
                    _ => break,
                }
            }
            cart.ticking.set_value(false);
            cart.set_seconds_remaining.set(None);
            cart.set_items.set(vec![]);
            cart.set_promo_code.set(None);
            cart.set_discount.set(0.0);
            cart.set_promo_status.set(PromoStatus::Idle);
        });
    }
}
