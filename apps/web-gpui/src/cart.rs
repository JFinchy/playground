//! The cart as a GPUI entity: views read it, `cx.notify()` re-renders every view
//! observing it. Same rules as the other apps: a 5-minute timer starts on the
//! first add and empties the cart when it runs out; SAVE10 and MINUS20 are valid
//! codes, checked after a fake 1 s round trip. Persisted to localStorage.

use std::time::Duration;

use gpui::{Context, Task};
use serde::{Deserialize, Serialize};

use crate::api::Product;
use crate::web;

const STORAGE_KEY: &str = "cart-gpui";
const INITIAL_TIMER: u32 = 300;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum PromoStatus {
    #[default]
    Idle,
    Validating,
    Valid,
    Invalid,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
pub struct Line {
    pub product: Product,
    pub quantity: u32,
}

/// What survives a reload.
#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
struct Saved {
    items: Vec<Line>,
    promo_code: Option<String>,
    discount: f64,
    seconds_remaining: Option<u32>,
}

#[derive(Default)]
pub struct Cart {
    pub items: Vec<Line>,
    pub promo_code: Option<String>,
    pub discount: f64,
    pub promo_status: PromoStatus,
    pub seconds_remaining: Option<u32>,
    ticker: Option<Task<()>>,
    validation: Option<Task<()>>,
}

impl Cart {
    pub fn load(cx: &mut Context<Self>) -> Self {
        let saved: Saved = web::storage_get(STORAGE_KEY)
            .and_then(|raw| serde_json::from_str(&raw).ok())
            .unwrap_or_default();
        let mut cart = Cart {
            items: saved.items,
            promo_code: saved.promo_code,
            discount: saved.discount,
            seconds_remaining: saved.seconds_remaining,
            ..Default::default()
        };
        // A reload mid-countdown carries on counting.
        if cart.seconds_remaining.is_some() {
            cart.start_ticker(cx);
        }
        cart
    }

    pub fn count(&self) -> u32 {
        self.items.iter().map(|l| l.quantity).sum()
    }

    pub fn subtotal(&self) -> f64 {
        self.items
            .iter()
            .map(|l| l.product.price * l.quantity as f64)
            .sum()
    }

    pub fn total(&self) -> f64 {
        (self.subtotal() - self.discount).max(0.0)
    }

    fn changed(&mut self, cx: &mut Context<Self>) {
        let saved = Saved {
            items: self.items.clone(),
            promo_code: self.promo_code.clone(),
            discount: self.discount,
            seconds_remaining: self.seconds_remaining,
        };
        if let Ok(json) = serde_json::to_string(&saved) {
            web::storage_set(STORAGE_KEY, &json);
        }
        web::set_cart_count(self.count());
        cx.notify();
    }

    fn start_ticker(&mut self, cx: &mut Context<Self>) {
        if self.ticker.is_some() {
            return;
        }
        self.ticker = Some(cx.spawn(async move |this, cx| {
            loop {
                cx.background_executor().timer(Duration::from_secs(1)).await;
                let Ok(running) = this.update(cx, |cart, cx| cart.tick(cx)) else {
                    return;
                };
                if !running {
                    return;
                }
            }
        }));
    }

    /// One second of the checkout timer. Returns whether it keeps running.
    fn tick(&mut self, cx: &mut Context<Self>) -> bool {
        match self.seconds_remaining {
            None => {
                self.ticker = None;
                false
            }
            Some(0) => {
                let ticker = self.ticker.take();
                *self = Cart::default();
                self.changed(cx);
                // Dropping the running task's own handle last, after the update.
                drop(ticker);
                false
            }
            Some(s) => {
                self.seconds_remaining = Some(s - 1);
                self.changed(cx);
                true
            }
        }
    }

    pub fn add(&mut self, product: &Product, cx: &mut Context<Self>) {
        match self.items.iter_mut().find(|l| l.product.id == product.id) {
            Some(line) => line.quantity += 1,
            None => self.items.push(Line {
                product: product.clone(),
                quantity: 1,
            }),
        }
        if self.seconds_remaining.is_none() {
            self.seconds_remaining = Some(INITIAL_TIMER);
            self.start_ticker(cx);
        }
        self.changed(cx);
    }

    pub fn remove(&mut self, product_id: &str, cx: &mut Context<Self>) {
        self.items.retain(|l| l.product.id != product_id);
        self.changed(cx);
    }

    pub fn apply_promo(&mut self, code: String, cx: &mut Context<Self>) {
        self.promo_status = PromoStatus::Validating;
        self.changed(cx);
        self.validation = Some(cx.spawn(async move |this, cx| {
            cx.background_executor().timer(Duration::from_secs(1)).await;
            this.update(cx, |cart, cx| {
                let upper = code.trim().to_uppercase();
                let sub = cart.subtotal();
                let discount = match upper.as_str() {
                    "SAVE10" => Some(sub * 0.1),
                    "MINUS20" => Some(sub.min(20.0)),
                    _ => None,
                };
                match discount {
                    Some(d) => {
                        cart.promo_code = Some(upper);
                        cart.discount = d;
                        cart.promo_status = PromoStatus::Valid;
                    }
                    None => {
                        cart.promo_code = None;
                        cart.discount = 0.0;
                        cart.promo_status = PromoStatus::Invalid;
                    }
                }
                cart.changed(cx);
            })
            .ok();
        }));
    }

    pub fn reset_promo(&mut self, cx: &mut Context<Self>) {
        self.validation = None;
        self.promo_code = None;
        self.discount = 0.0;
        self.promo_status = PromoStatus::Idle;
        self.changed(cx);
    }
}
