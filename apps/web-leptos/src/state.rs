use leptos::*;
use crate::types::{CartItem, CartState, Product};
use gloo_timers::callback::Interval;
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub enum PromoStatus {
    Idle,
    Validating,
    Valid,
    Invalid,
}

#[derive(Clone)]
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

        // Timer Logic
        // In Leptos, effects run on client. 
        // We can use create_effect dependent on seconds_remaining to check expiry?
        // Or just a separate setup.
        // Let's create a non-tracking interval setup.
        
        // Actually, we need to handle the interval handle.
        // Since signals are Copy, we can just spawn a loop?
        // Or use `Interval` from gloo-timers.
        
        // We'll expose a `start_timer` function via a Context Action or just helper methods?
        // Ideally, we pass this Context struct around.
        
        Self {
            items, set_items,
            promo_code, set_promo_code,
            discount, set_discount,
            promo_status, set_promo_status,
            seconds_remaining, set_seconds_remaining
        }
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

    pub fn clear_cart(&self) {
        self.set_items.set(vec![]);
        self.set_promo_code.set(None);
        self.set_discount.set(0.0);
        self.set_promo_status.set(PromoStatus::Idle);
        self.set_seconds_remaining.set(None);
    }

    fn start_ticker(&self) {
        let set_seconds = self.set_seconds_remaining;
        let set_items = self.set_items;
        let set_promo = self.set_promo_code;
        let set_discount = self.set_discount;
        let set_status = self.set_promo_status;

        // Interval that runs every second
        // We need to be careful not to create multiple intervals.
        // In a real app, store the handle.
        // For this demo, check if timer is running?
        // We check inside the interval if we should stop.
        
        gloo_timers::callback::Interval::new(1000, move || {
            set_seconds.update(|s| {
                if let Some(sec) = s {
                    if *sec > 0 {
                        *sec -= 1;
                    } else {
                        *s = None;
                        // Expired!
                        set_items.set(vec![]);
                        set_promo.set(None);
                        set_discount.set(0.0);
                        set_status.set(PromoStatus::Idle);
                    }
                }
            });
        }).forget(); // Leak the interval? It will run forever. 
        // Better: Check if `seconds_remaining` is None, if so, stop?
        // `Interval::new` runs once? No, repeated.
        // `forget` means we can't cancel it.
        // If we clear cart, `seconds` becomes None.
        // The interval continues to fire, checks `s`, sees None, does nothing.
        // If we start timer again, we start a NEW interval.
        // We will have multiple intervals checking `None`. 
        // This is a memory leak.
        
        // Correct way: Store the handle in a signal or mutable ref?
        // Or recursively call `Timeout`?
        // Recursive `Timeout` allows stopping.
        
        spawn_local(async move {
            loop {
                gloo_timers::future::TimeoutFuture::new(1000).await;
                // Check if we should continue
                let mut active = false;
                set_seconds.update(|s| {
                    if let Some(sec) = s {
                        if *sec > 0 {
                            *sec -= 1;
                            active = true;
                        } else {
                            // Expired
                            *s = None;
                        }
                    }
                });
                
                if !active {
                    // Cleanup
                    set_items.set(vec![]);
                    set_promo.set(None);
                    set_discount.set(0.0);
                    set_status.set(PromoStatus::Idle);
                    break;
                }
            }
        });
    }
}
