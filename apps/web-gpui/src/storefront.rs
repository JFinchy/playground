//! TechStore on GPUI, Zed's GPU UI framework, compiled to WebAssembly. There is
//! no DOM: GPUI lays the page out with Taffy and paints every pixel into one
//! `<canvas>` through WebGPU (or WebGL2). Same storefront, cart rules and
//! Tailwind sizes and colours as `apps/web-vanilla`, so screenshots compare.

use std::{borrow::Cow, time::Duration};

use gpui::{
    Animation, AnimationExt, AnyElement, App, AssetSource, BoxShadow, ClickEvent, Context, Entity,
    FocusHandle, FontWeight, KeyDownEvent, ObjectFit, Pixels, SharedString, Task, Window,
    WindowOptions, div, ease_in_out, hsla, img, point, prelude::*, px, rgb, rgba, svg,
};

use crate::api::{self, Product, js_number, money};
use crate::cart::{Cart, PromoStatus};
use crate::web;

// ------------------------------------------------------------- Tailwind 4

const WHITE: u32 = 0xffffff;
const GRAY_50: u32 = 0xf9fafb;
const GRAY_100: u32 = 0xf3f4f6;
const GRAY_200: u32 = 0xe5e7eb;
const GRAY_400: u32 = 0x99a1af;
const GRAY_500: u32 = 0x6a7282;
const GRAY_600: u32 = 0x4a5565;
const GRAY_800: u32 = 0x1e2939;
const GRAY_900: u32 = 0x101828;
const BLUE_100: u32 = 0xdbeafe;
const BLUE_600: u32 = 0x155dfc;
const BLUE_700: u32 = 0x1447e6;
const BLUE_800: u32 = 0x193cb8;
const RED_500: u32 = 0xfb2c36;
const ORANGE_100: u32 = 0xffedd4;
const ORANGE_800: u32 = 0x9f2d00;
const GREEN_600: u32 = 0x00a63e;
const GREEN_700: u32 = 0x008236;

const FONT: &str = "Inter";
const STRATEGY: &str = "GPUI entities";
const DRAWER_WIDTH: f32 = 384.;

/// Tailwind's text-* utilities set a font size and a line height together.
trait Tw: Styled + Sized {
    fn tw_text(self, size: f32, leading: f32) -> Self {
        self.text_size(px(size)).line_height(px(leading))
    }
    fn tw_xs(self) -> Self {
        self.tw_text(12., 16.)
    }
    fn tw_sm(self) -> Self {
        self.tw_text(14., 20.)
    }
    fn tw_base(self) -> Self {
        self.tw_text(16., 24.)
    }
    fn tw_lg(self) -> Self {
        self.tw_text(18., 28.)
    }
    fn tw_xl(self) -> Self {
        self.tw_text(20., 28.)
    }
}
impl<T: Styled> Tw for T {}

fn shadow(y: f32, blur: f32, spread: f32) -> BoxShadow {
    BoxShadow {
        color: hsla(0., 0., 0., 0.1),
        offset: point(px(0.), px(y)),
        blur_radius: px(blur),
        spread_radius: px(spread),
        inset: false,
    }
}
/// `shadow-sm`: 0 1px 3px 0, 0 1px 2px -1px, both black at 10%.
fn shadow_sm() -> Vec<BoxShadow> {
    vec![shadow(1., 3., 0.), shadow(1., 2., -1.)]
}
/// `shadow-md`: 0 4px 6px -1px, 0 2px 4px -2px.
fn shadow_md() -> Vec<BoxShadow> {
    vec![shadow(4., 6., -1.), shadow(2., 4., -2.)]
}
/// `shadow-xl`: 0 20px 25px -5px, 0 8px 10px -6px.
fn shadow_xl() -> Vec<BoxShadow> {
    vec![shadow(20., 25., -5.), shadow(8., 10., -6.)]
}

/// Tailwind's `container`: max-width steps at each breakpoint.
fn container_width(viewport: Pixels) -> Pixels {
    let w = f32::from(viewport);
    let max = [1536., 1280., 1024., 768., 640.]
        .into_iter()
        .find(|bp| w >= *bp)
        .unwrap_or(w);
    px(max)
}

// ----------------------------------------------------------------- assets

const CART_ICON: &[u8] = br#"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="black"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 3h2l.4 2M7 13h10l4-8H5.4M7 13L5.4 5M7 13l-2.293 2.293c-.63.63-.184 1.707.707 1.707H17m0 0a2 2 0 100 4 2 2 0 000-4zm-8 2a2 2 0 11-4 0 2 2 0 014 0z"/></svg>"#;

/// Assets compiled into the binary: there is no filesystem in the browser.
struct Assets;
impl AssetSource for Assets {
    fn load(&self, path: &str) -> anyhow::Result<Option<Cow<'static, [u8]>>> {
        Ok(match path {
            "icons/cart.svg" => Some(Cow::Borrowed(CART_ICON)),
            _ => None,
        })
    }
    fn list(&self, _path: &str) -> anyhow::Result<Vec<SharedString>> {
        Ok(vec!["icons/cart.svg".into()])
    }
}

// ------------------------------------------------------------------ views

enum Load<T> {
    Loading,
    Failed,
    Ready(T),
}

enum Route {
    Home,
    Detail { id: String, product: Load<Option<Product>> },
}

fn route_for(path: &str) -> Route {
    match path.strip_prefix("/product/") {
        Some(id) if !id.is_empty() && !id.contains('/') => Route::Detail {
            id: id.to_string(),
            product: Load::Loading,
        },
        _ => Route::Home,
    }
}

struct Storefront {
    cart: Entity<Cart>,
    products: Load<Vec<Product>>,
    route: Route,
    drawer_open: bool,
    /// Bumped on every open/close so the slide animation restarts.
    drawer_moves: usize,
    promo_input: String,
    promo_focus: FocusHandle,
    first_frame_marked: bool,
    _tasks: Vec<Task<()>>,
}

impl Storefront {
    fn new(cx: &mut Context<Self>) -> Self {
        let cart = cx.new(Cart::load);
        web::set_cart_count(cart.read(cx).count());
        cx.observe(&cart, |_, _, cx| cx.notify()).detach();

        let client = cx.http_client();
        let products = cx.spawn(async move |this, cx| {
            let result = api::products(client).await;
            this.update(cx, |this, cx| {
                this.products = match result {
                    Ok(list) => {
                        web::set_product_count(list.len() as u32);
                        Load::Ready(list)
                    }
                    Err(error) => {
                        log::error!("loading products: {error:#}");
                        Load::Failed
                    }
                };
                cx.notify();
            })
            .ok();
        });

        let mut this = Storefront {
            cart,
            products: Load::Loading,
            route: Route::Home,
            drawer_open: false,
            drawer_moves: 0,
            promo_input: String::new(),
            promo_focus: cx.focus_handle(),
            first_frame_marked: false,
            _tasks: vec![products],
        };
        this.show(route_for(&web::pathname()), cx);
        this
    }

    /// Switches page, starting the product fetch for a detail route.
    fn show(&mut self, route: Route, cx: &mut Context<Self>) {
        if let Route::Detail { id, .. } = &route {
            let client = cx.http_client();
            let id = id.clone();
            self._tasks.push(cx.spawn(async move |this, cx| {
                let result = api::product(client, id.clone()).await;
                this.update(cx, |this, cx| {
                    if let Route::Detail { id: current, product } = &mut this.route
                        && *current == id
                    {
                        *product = match result {
                            Ok(p) => Load::Ready(p),
                            Err(_) => Load::Ready(None),
                        };
                        cx.notify();
                    }
                })
                .ok();
            }));
        }
        self.route = route;
        cx.notify();
    }

    fn navigate(&mut self, path: &str, cx: &mut Context<Self>) {
        web::push_path(path);
        self.show(route_for(path), cx);
    }

    fn set_drawer(&mut self, open: bool, cx: &mut Context<Self>) {
        if self.drawer_open != open {
            self.drawer_open = open;
            self.drawer_moves += 1;
            cx.notify();
        }
    }

    fn on_promo_key(&mut self, event: &KeyDownEvent, _: &mut Window, cx: &mut Context<Self>) {
        let ks = &event.keystroke;
        if ks.modifiers.platform || ks.modifiers.control {
            return;
        }
        match ks.key.as_str() {
            "backspace" => {
                self.promo_input.pop();
            }
            "enter" => {
                let code = self.promo_input.clone();
                self.cart.update(cx, |c, cx| c.apply_promo(code, cx));
            }
            _ => match &ks.key_char {
                Some(ch) if !ch.chars().any(char::is_control) => self.promo_input.push_str(ch),
                _ => return,
            },
        }
        cx.stop_propagation();
        cx.notify();
    }

    // ------------------------------------------------------------- header

    fn header(&self, width: Pixels, cx: &mut Context<Self>) -> impl IntoElement {
        let count = self.cart.read(cx).count();
        div()
            .flex_none()
            .w_full()
            .bg(rgb(WHITE))
            .border_b_1()
            .border_color(rgb(GRAY_900))
            .child(
                div()
                    .w_full()
                    .max_w(width)
                    .mx_auto()
                    .px_4()
                    .h_16()
                    .flex()
                    .justify_between()
                    .items_center()
                    .child(
                        div()
                            .flex()
                            .items_center()
                            .gap_8()
                            .child(
                                div()
                                    .id("logo")
                                    .flex()
                                    .gap(px(5.))
                                    .tw_xl()
                                    .font_weight(FontWeight::BLACK)
                                    .text_color(rgb(BLUE_600))
                                    .cursor_pointer()
                                    .on_click(cx.listener(|this, _, _, cx| this.navigate("/", cx)))
                                    .child("TechStore")
                                    .child(
                                        div()
                                            .font_weight(FontWeight::LIGHT)
                                            .text_color(rgb(GRAY_400))
                                            .child("GPUI"),
                                    ),
                            )
                            .child(
                                div()
                                    .id("nav-shop")
                                    .tw_sm()
                                    .font_weight(FontWeight::MEDIUM)
                                    .text_color(rgb(GRAY_600))
                                    .cursor_pointer()
                                    .hover(|s| s.text_color(rgb(BLUE_600)))
                                    .on_click(cx.listener(|this, _, _, cx| this.navigate("/", cx)))
                                    .child("Shop"),
                            ),
                    )
                    .child(
                        div()
                            .id("open-cart")
                            .p_2()
                            .cursor_pointer()
                            .text_color(rgb(GRAY_600))
                            .hover(|s| s.text_color(rgb(BLUE_600)))
                            .on_click(cx.listener(|this, _, _, cx| this.set_drawer(true, cx)))
                            .child(
                                div()
                                    .relative()
                                    .size_6()
                                    .child(svg().path("icons/cart.svg").size_6().text_color(rgb(GRAY_600)))
                                    .when(count > 0, |el| {
                                        el.child(
                                            div()
                                                .absolute()
                                                .top(px(-8.))
                                                .right(px(-8.))
                                                .size_5()
                                                .rounded_full()
                                                .bg(rgb(RED_500))
                                                .border_2()
                                                .border_color(rgb(WHITE))
                                                .shadow(shadow_sm())
                                                .flex()
                                                .items_center()
                                                .justify_center()
                                                .text_size(px(10.))
                                                .line_height(px(15.))
                                                .font_weight(FontWeight::BOLD)
                                                .text_color(rgb(WHITE))
                                                .child(count.to_string()),
                                        )
                                    }),
                            ),
                    ),
            )
    }

    // -------------------------------------------------------------- pages

    fn home(&self, viewport: Pixels, cx: &mut Context<Self>) -> AnyElement {
        let list = match &self.products {
            Load::Loading => return message("Loading products...", GRAY_900).p_4().into_any_element(),
            Load::Failed => {
                return message("Error loading products. Is the API running?", RED_500)
                    .p_4()
                    .into_any_element();
            }
            Load::Ready(list) => list,
        };
        let w = f32::from(viewport);
        let cols = if w >= 1024. {
            4
        } else if w >= 768. {
            3
        } else {
            1
        };
        let mut cards = Vec::with_capacity(list.len());
        for (ix, p) in list.iter().enumerate() {
            cards.push(self.card(ix, p, cx));
        }
        div()
            .grid()
            .grid_cols(cols)
            .gap_6()
            .children(cards)
            .into_any_element()
    }

    fn card(&self, ix: usize, p: &Product, cx: &mut Context<Self>) -> AnyElement {
        let href = format!("/product/{}", p.id);
        let open = {
            let href = href.clone();
            cx.listener(move |this, _: &ClickEvent, _, cx| this.navigate(&href, cx))
        };
        let open_title = cx.listener(move |this, _: &ClickEvent, _, cx| this.navigate(&href, cx));
        let product = p.clone();
        div()
            .id(("card", ix))
            .flex()
            .flex_col()
            .bg(rgb(WHITE))
            .rounded_xl()
            .border_1()
            .border_color(rgb(GRAY_200))
            .shadow(shadow_sm())
            .hover(|s| s.shadow(shadow_md()))
            .overflow_hidden()
            .child(
                div()
                    .id(("image", ix))
                    .h_48()
                    .bg(rgb(GRAY_100))
                    .rounded_t(px(11.))
                    .overflow_hidden()
                    .cursor_pointer()
                    .on_click(open)
                    .child(
                        img(p.image.clone())
                            .size_full()
                            .object_fit(ObjectFit::Cover)
                            .rounded_t(px(11.)),
                    ),
            )
            .child(
                div()
                    .p_4()
                    .flex()
                    .flex_col()
                    .flex_1()
                    .child(
                        div()
                            .id(("title", ix))
                            .mb_1()
                            .tw_base()
                            .font_weight(FontWeight::BOLD)
                            .text_color(rgb(GRAY_900))
                            .cursor_pointer()
                            .hover(|s| s.text_color(rgb(BLUE_600)))
                            .on_click(open_title)
                            .child(p.name.clone()),
                    )
                    .child(
                        div()
                            .flex_1()
                            .mb_4()
                            .tw_sm()
                            .text_color(rgb(GRAY_500))
                            .line_clamp(2)
                            .text_ellipsis()
                            .child(p.description.clone()),
                    )
                    .child(
                        div()
                            .flex()
                            .justify_between()
                            .items_center()
                            .pt_2()
                            .border_t_1()
                            .border_color(rgb(GRAY_50))
                            .child(
                                div()
                                    .tw_lg()
                                    .font_weight(FontWeight::BOLD)
                                    .text_color(rgb(GRAY_900))
                                    .child(format!("${}", js_number(p.price))),
                            )
                            .child(
                                div()
                                    .id(("add", ix))
                                    .px_4()
                                    .py_2()
                                    .rounded_lg()
                                    .bg(rgb(BLUE_600))
                                    .hover(|s| s.bg(rgb(BLUE_700)))
                                    .text_color(rgb(WHITE))
                                    .tw_sm()
                                    .font_weight(FontWeight::MEDIUM)
                                    .cursor_pointer()
                                    .on_click(cx.listener(move |this, _, _, cx| {
                                        this.cart.update(cx, |c, cx| c.add(&product, cx))
                                    }))
                                    .child("Add"),
                            ),
                    ),
            )
            .into_any_element()
    }

    fn detail(&self, cx: &mut Context<Self>) -> AnyElement {
        let Route::Detail { product, .. } = &self.route else {
            return div().into_any_element();
        };
        let p = match product {
            Load::Loading => {
                return message("Loading product details...", GRAY_500)
                    .p_8()
                    .into_any_element();
            }
            Load::Failed | Load::Ready(None) => {
                return message("Product not found", RED_500).p_8().into_any_element();
            }
            Load::Ready(Some(p)) => p.clone(),
        };
        let product = p.clone();
        div()
            .bg(rgb(WHITE))
            .rounded_xl()
            .shadow(shadow_sm())
            .border_1()
            .border_color(rgb(GRAY_200))
            .overflow_hidden()
            .child(
                div()
                    .p_6()
                    .child(
                        div()
                            .id("back")
                            // 24px, plus the 3px a browser leaves under an
                            // inline-block link for the line's descenders.
                            .mb(px(27.))
                            .tw_sm()
                            .font_weight(FontWeight::MEDIUM)
                            .text_color(rgb(BLUE_600))
                            .hover(|s| s.text_color(rgb(BLUE_800)))
                            .cursor_pointer()
                            .on_click(cx.listener(|this, _, _, cx| this.navigate("/", cx)))
                            .child("← Back to Products"),
                    )
                    .child(
                        div()
                            .grid()
                            .grid_cols(2)
                            .gap_8()
                            .child(
                                div()
                                    .aspect_square()
                                    .rounded_lg()
                                    .overflow_hidden()
                                    .bg(rgb(GRAY_100))
                                    .child(
                                        img(p.image.clone())
                                            .size_full()
                                            .object_fit(ObjectFit::Cover)
                                            .rounded_lg(),
                                    ),
                            )
                            .child(
                                div()
                                    .flex()
                                    .flex_col()
                                    .child(
                                        div()
                                            .mb_2()
                                            .tw_text(30., 36.)
                                            .font_weight(FontWeight::BLACK)
                                            .text_color(rgb(GRAY_900))
                                            .child(p.name.clone()),
                                    )
                                    .child(
                                        div()
                                            .mb_6()
                                            .tw_text(24., 32.)
                                            .font_weight(FontWeight::BOLD)
                                            .text_color(rgb(BLUE_600))
                                            .child(format!("${}", js_number(p.price))),
                                    )
                                    .child(
                                        div()
                                            // The DOM apps say `prose prose-sm` here with no
                                            // typography plugin, so it is plain body text.
                                            .mb_8()
                                            .flex()
                                            .flex_col()
                                            .tw_base()
                                            .text_color(rgb(GRAY_600))
                                            .child(p.description.clone())
                                            .child(format!("Stock: {}", p.stock)),
                                    )
                                    .child(
                                        div()
                                            .mt_auto()
                                            .child(
                                                div()
                                                    .mb_4()
                                                    .p_4()
                                                    .rounded_lg()
                                                    .bg(rgb(GRAY_50))
                                                    .border_1()
                                                    .border_color(rgb(GRAY_100))
                                                    .child(
                                                        div()
                                                            .mb_2()
                                                            .flex()
                                                            .gap(px(4.))
                                                            .tw_sm()
                                                            .font_weight(FontWeight::MEDIUM)
                                                            .text_color(rgb(GRAY_500))
                                                            .child("Active Strategy:")
                                                            .child(
                                                                div()
                                                                    .font_weight(FontWeight::BOLD)
                                                                    .text_color(rgb(GRAY_900))
                                                                    .child(STRATEGY.to_uppercase()),
                                                            ),
                                                    )
                                                    .child(
                                                        div()
                                                            .tw_xs()
                                                            .text_color(rgb(GRAY_400))
                                                            .child("Adding to cart updates a GPUI entity; cx.notify() repaints the canvas."),
                                                    ),
                                            )
                                            .child(
                                                div()
                                                    .id("add-to-cart")
                                                    .w_full()
                                                    .py_3()
                                                    .px_6()
                                                    .flex()
                                                    .justify_center()
                                                    .rounded_lg()
                                                    .bg(rgb(BLUE_600))
                                                    .hover(|s| s.bg(rgb(BLUE_700)).shadow(shadow_xl()))
                                                    .shadow(shadow_md())
                                                    .text_color(rgb(WHITE))
                                                    .tw_lg()
                                                    .font_weight(FontWeight::BOLD)
                                                    .cursor_pointer()
                                                    .on_click(cx.listener(move |this, _, _, cx| {
                                                        this.cart.update(cx, |c, cx| c.add(&product, cx))
                                                    }))
                                                    .child("Add to Cart"),
                                            ),
                                    ),
                            ),
                    ),
            )
            .into_any_element()
    }

    // ------------------------------------------------------------- drawer

    fn drawer(&self, window: &Window, cx: &mut Context<Self>) -> impl IntoElement {
        let cart = self.cart.read(cx);
        let empty = cart.items.is_empty();

        let rows = cart.items.iter().enumerate().map(|(ix, line)| {
            let id = line.product.id.clone();
            div()
                .flex()
                .justify_between()
                .items_center()
                .pb_2()
                .border_b_1()
                .border_color(rgb(GRAY_900))
                .child(
                    div()
                        .child(div().font_weight(FontWeight::MEDIUM).child(line.product.name.clone()))
                        .child(
                            div()
                                .tw_sm()
                                .text_color(rgb(GRAY_500))
                                .child(format!("${} x {}", js_number(line.product.price), line.quantity)),
                        ),
                )
                .child(
                    div()
                        .flex()
                        .items_center()
                        .gap_3()
                        .child(
                            div()
                                .font_weight(FontWeight::BOLD)
                                .child(format!("${}", money(line.product.price * line.quantity as f64))),
                        )
                        .child(
                            div()
                                .id(("remove", ix))
                                .text_color(rgb(GRAY_400))
                                .hover(|s| s.text_color(rgb(RED_500)))
                                .cursor_pointer()
                                .on_click(cx.listener(move |this, _, _, cx| {
                                    let id = id.clone();
                                    this.cart.update(cx, |c, cx| c.remove(&id, cx))
                                }))
                                .child("×"),
                        ),
                )
        });

        let validating = cart.promo_status == PromoStatus::Validating;
        let focused = self.promo_focus.is_focused(window);
        let promo = div()
            .p_3()
            .rounded(px(4.))
            .bg(rgb(WHITE))
            .border_1()
            .border_color(rgb(GRAY_200))
            .map(|el| match &cart.promo_code {
                Some(code) => el.child(
                    div()
                        .flex()
                        .justify_between()
                        .items_center()
                        .child(
                            div()
                                .font_weight(FontWeight::MEDIUM)
                                .text_color(rgb(GREEN_600))
                                .child(format!("Code {code} applied!")),
                        )
                        .child(
                            div()
                                .id("promo-remove")
                                .tw_xs()
                                .text_color(rgb(RED_500))
                                .underline()
                                .cursor_pointer()
                                .on_click(cx.listener(|this, _, _, cx| {
                                    this.promo_input.clear();
                                    this.cart.update(cx, |c, cx| c.reset_promo(cx));
                                }))
                                .child("Remove"),
                        ),
                ),
                None => el.child(
                    div()
                        .flex()
                        .gap_2()
                        .child(
                            div()
                                .id("promo-input")
                                .track_focus(&self.promo_focus)
                                .on_key_down(cx.listener(Self::on_promo_key))
                                .on_click(cx.listener(|this, _, window, cx| {
                                    window.focus(&this.promo_focus, cx);
                                    cx.notify();
                                }))
                                .flex_1()
                                .flex()
                                .items_center()
                                .px_2()
                                .py_1()
                                .rounded(px(4.))
                                .border_1()
                                .border_color(rgb(if focused { BLUE_600 } else { GRAY_900 }))
                                .tw_sm()
                                .cursor_text()
                                .map(|el| {
                                    if self.promo_input.is_empty() && !focused {
                                        el.text_color(rgb(GRAY_400)).child("Promo Code")
                                    } else {
                                        el.child(self.promo_input.clone())
                                    }
                                })
                                .when(focused, |el| el.child(div().w(px(1.)).h(px(16.)).bg(rgb(GRAY_900)))),
                        )
                        .child(
                            div()
                                .id("promo-apply")
                                .px_3()
                                .py_1()
                                .rounded(px(4.))
                                .bg(rgb(GRAY_800))
                                .text_color(rgb(WHITE))
                                .tw_sm()
                                .when(validating, |el| el.opacity(0.5))
                                .when(!validating, |el| el.cursor_pointer())
                                .on_click(cx.listener(|this, _, _, cx| {
                                    if this.cart.read(cx).promo_status == PromoStatus::Validating {
                                        return;
                                    }
                                    let code = this.promo_input.clone();
                                    this.cart.update(cx, |c, cx| c.apply_promo(code, cx));
                                }))
                                .child(if validating { "..." } else { "Apply" }),
                        ),
                ),
            })
            .when(cart.promo_status == PromoStatus::Invalid, |el| {
                el.child(div().mt_1().tw_xs().text_color(rgb(RED_500)).child("Invalid code"))
            });

        let row = || div().flex().justify_between().items_center();
        let totals = div()
            .child(
                row()
                    .mb_1()
                    .child(div().text_color(rgb(GRAY_600)).child("Subtotal:"))
                    .child(div().font_weight(FontWeight::MEDIUM).child(format!("${}", money(cart.subtotal())))),
            )
            .when(cart.discount > 0., |el| {
                el.child(
                    row()
                        .mb_1()
                        .text_color(rgb(GREEN_600))
                        .child("Discount:")
                        .child(format!("-${}", money(cart.discount))),
                )
            })
            .child(
                row()
                    .mt_2()
                    .pt_2()
                    .border_t_1()
                    .border_color(rgb(GRAY_900))
                    .child(div().tw_lg().font_weight(FontWeight::BOLD).child("Total:"))
                    .child(
                        div()
                            .tw_xl()
                            .font_weight(FontWeight::BOLD)
                            .text_color(rgb(GREEN_600))
                            .child(format!("${}", money(cart.total()))),
                    ),
            );

        let panel = div()
            .id("drawer")
            .occlude()
            .absolute()
            .top_0()
            .bottom_0()
            .w(px(DRAWER_WIDTH))
            .flex()
            .flex_col()
            .bg(rgb(WHITE))
            .shadow(shadow_xl())
            .child(
                div()
                    .p_4()
                    .border_b_1()
                    .border_color(rgb(GRAY_900))
                    .bg(rgb(GRAY_50))
                    .flex()
                    .justify_between()
                    .items_center()
                    .child(div().tw_xl().font_weight(FontWeight::BOLD).child("Shopping Cart"))
                    .child(
                        div()
                            .id("close-cart")
                            .text_color(rgb(GRAY_500))
                            .hover(|s| s.text_color(rgb(0x000000)))
                            .cursor_pointer()
                            .on_click(cx.listener(|this, _, _, cx| this.set_drawer(false, cx)))
                            .child("Close"),
                    ),
            )
            .when_some(cart.seconds_remaining, |el, s| {
                el.child(
                    div()
                        .p_2()
                        .flex()
                        .justify_center()
                        .bg(rgb(ORANGE_100))
                        .text_color(rgb(ORANGE_800))
                        .tw_sm()
                        .font_weight(FontWeight::BOLD)
                        .child(format!("Time Remaining: {}:{:02}", s / 60, s % 60)),
                )
            })
            .child(
                div()
                    .p_2()
                    .flex()
                    .justify_center()
                    .gap(px(7.))
                    .bg(rgb(BLUE_100))
                    .text_color(rgb(BLUE_800))
                    .tw_xs()
                    .child("Active Strategy:")
                    .child(div().font_weight(FontWeight::BOLD).child(STRATEGY.to_uppercase())),
            )
            .child(
                div()
                    .id("cart-items")
                    .flex_1()
                    .overflow_y_scroll()
                    .p_4()
                    .when(empty, |el| {
                        el.child(
                            div()
                                .mt_10()
                                .flex()
                                .justify_center()
                                .text_color(rgb(GRAY_500))
                                .child("Your cart is empty."),
                        )
                    })
                    .child(div().flex().flex_col().gap_4().children(rows)),
            )
            .child(
                div()
                    .p_4()
                    .border_t_1()
                    .border_color(rgb(GRAY_900))
                    .bg(rgb(GRAY_50))
                    .flex()
                    .flex_col()
                    .gap_4()
                    .when(!empty, |el| el.child(promo))
                    .child(totals)
                    .child(
                        div()
                            .id("checkout")
                            .w_full()
                            .py_3()
                            .flex()
                            .justify_center()
                            .rounded_lg()
                            .bg(rgb(GREEN_600))
                            .hover(|s| s.bg(rgb(GREEN_700)))
                            .text_color(rgb(WHITE))
                            .font_weight(FontWeight::BOLD)
                            .cursor_pointer()
                            .child("Checkout"),
                    ),
            );

        // Slides in from the right over 300 ms, like `transition-transform duration-300`.
        let open = self.drawer_open;
        let width = DRAWER_WIDTH;
        if self.drawer_moves == 0 {
            return panel.right(px(-width)).into_any_element();
        }
        panel
            .with_animation(
                ("drawer-slide", self.drawer_moves),
                Animation::new(Duration::from_millis(300)).with_easing(ease_in_out),
                move |el, delta| {
                    let shown = if open { delta } else { 1. - delta };
                    el.right(px(-width * (1. - shown)))
                },
            )
            .into_any_element()
    }
}

fn message(text: &'static str, color: u32) -> gpui::Div {
    div().flex().justify_center().text_color(rgb(color)).child(text)
}

impl Render for Storefront {
    fn render(&mut self, window: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let viewport = window.viewport_size().width;
        let width = container_width(viewport);

        if !self.first_frame_marked {
            web::mark_next_frame("gpui:first-frame");
        }
        if !self.first_frame_marked && matches!(self.products, Load::Ready(_)) {
            self.first_frame_marked = true;
            web::mark_next_frame("gpui:products-frame");
        }

        let page = match self.route {
            Route::Home => self.home(viewport, cx),
            Route::Detail { .. } => self.detail(cx),
        };

        div()
            .size_full()
            .relative()
            .flex()
            .flex_col()
            .bg(rgb(GRAY_50))
            .text_color(rgb(GRAY_900))
            .font_family(FONT)
            .tw_base()
            .child(self.header(width, cx))
            .child(
                div()
                    .id("main")
                    .flex_1()
                    .overflow_y_scroll()
                    .child(div().w_full().max_w(width).mx_auto().px_4().py_8().child(page)),
            )
            .when(self.drawer_open, |el| {
                el.child(
                    div()
                        .id("backdrop")
                        .occlude()
                        .absolute()
                        .top_0()
                        .left_0()
                        .size_full()
                        .bg(rgba(0x00000080))
                        .on_click(cx.listener(|this, _, _, cx| this.set_drawer(false, cx))),
                )
            })
            .child(self.drawer(window, cx))
    }
}

// ------------------------------------------------------------------- boot

/// Inter at the five weights the page uses. Static files, not the variable
/// font: gpui 0.3.0 draws a variable face at its default weight only (named
/// instances landed on GPUI's main branch after the release).
const INTER: [&[u8]; 5] = [
    include_bytes!("../assets/fonts/Inter-Light.ttf"),
    include_bytes!("../assets/fonts/Inter-Regular.ttf"),
    include_bytes!("../assets/fonts/Inter-Medium.ttf"),
    include_bytes!("../assets/fonts/Inter-Bold.ttf"),
    include_bytes!("../assets/fonts/Inter-Black.ttf"),
];

pub fn run() {
    // Single-threaded: the multithreaded build needs nightly Rust, build-std and
    // a cross-origin-isolated page (COOP/COEP), and this page does no heavy work.
    let platform = std::rc::Rc::new(gpui_platform_web::WebPlatform::new(false));
    let http = std::sync::Arc::new(platform.fetch_http_client());
    gpui::Application::with_platform(platform)
        .with_assets(Assets)
        .with_http_client(http)
        .run(|cx: &mut App| {
            if let Err(error) = cx.text_system().add_fonts(INTER.iter().map(|f| Cow::Borrowed(*f)).collect()) {
                log::error!("loading Inter: {error:#}");
            }
            let window = cx.open_window(WindowOptions::default(), |_, cx| cx.new(Storefront::new));
            cx.spawn(async move |cx| match window.await {
                Ok(handle) => {
                    // Back/forward: re-read the URL into the view.
                    let mut async_cx = cx.clone();
                    web::on_popstate(move || {
                        let _ = handle.update(&mut async_cx, |view, _, cx| {
                            view.show(route_for(&web::pathname()), cx)
                        });
                    });
                }
                Err(error) => log::error!("opening the window: {error:#}"),
            })
            .detach();
            cx.activate(true);
        });
}
