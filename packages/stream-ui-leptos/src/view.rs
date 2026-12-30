//! The Leptos renderer. It draws the DOM of the README's "Shared DOM and styling" table, so
//! `@techstore/stream-ui/styles.css` styles it.
//!
//! Each node has one signal holding its current `Rc<Node>`, and one view that lasts as long as
//! the node does. An `Update` only writes the signals it names, and memos below them limit DOM
//! writes to the parts that changed, so focus and control state stay where they are.

use crate::{format_cell, format_price, format_status, Cell, ControlValue, Node, Props, Row, StreamUi, Update, Value};
use leptos::{html, *};
use std::{
    cell::{Cell as Flag, RefCell},
    collections::HashMap,
    rc::Rc,
};
use web_sys::wasm_bindgen::JsCast;

/// What a mounted screen holds for a node.
#[derive(Clone, Copy)]
struct Slot {
    /// New for every node, so that an id removed and added again gets a new view.
    serial: u64,
    node: RwSignal<Rc<Node>>,
}

#[derive(Clone)]
struct Mounted {
    ui: StreamUi,
    /// Starts the DOM ids of this mount.
    prefix: Rc<str>,
    slots: Rc<RefCell<HashMap<Rc<str>, Slot>>>,
    serial: Rc<Flag<u64>>,
}

impl Mounted {
    fn new(ui: StreamUi) -> Self {
        thread_local!(static MOUNTS: Flag<u64> = const { Flag::new(0) });
        let mount = MOUNTS.with(|count| {
            count.set(count.get() + 1);
            count.get()
        });
        Mounted {
            ui,
            prefix: format!("suil{mount}").into(),
            slots: Default::default(),
            serial: Default::default(),
        }
    }

    fn dom_id(&self, node: &str, part: &str) -> String {
        format!("{}-{node}-{part}", self.prefix)
    }

    fn create(&self, node: Rc<Node>) -> Slot {
        self.serial.set(self.serial.get() + 1);
        let slot = Slot {
            serial: self.serial.get(),
            node: create_rw_signal(node.clone()),
        };
        self.slots.borrow_mut().insert(node.id.clone(), slot);
        slot
    }

    /// Slots for a node that arrived before the mount, and for everything under it.
    fn create_tree(&self, node: &Rc<Node>) -> Slot {
        for child in &node.children {
            self.create_tree(child);
        }
        self.create(node.clone())
    }

    fn apply(
        &self,
        Update {
            added, updated, removed, ..
        }: &Update,
    ) {
        let gone: Vec<Slot> = {
            let mut slots = self.slots.borrow_mut();
            removed.iter().filter_map(|id| slots.remove(id.as_str())).collect()
        };
        // Removals on their own, before anything is added: `<For>` moves the views it keeps when
        // one change both removes and appends, and a moved element loses focus.
        if !gone.is_empty() {
            for id in updated {
                let slot = self.slots.borrow().get(id.as_str()).copied();
                if let Some(slot) = slot {
                    // The old list again, which now lacks the children with no signal.
                    slot.node.update(|_| {});
                }
            }
        }
        // Every new signal next: a parent may only list a child that has one. A node can be
        // missing if a later change, still to be delivered, has removed it.
        let changed: Vec<(Slot, Rc<Node>)> = added
            .iter()
            .chain(updated)
            .filter_map(|id| {
                let node = self.ui.get_node(id)?;
                let slot = self.slots.borrow().get(id.as_str()).copied();
                match slot {
                    Some(slot) => Some((slot, node)),
                    None => {
                        self.create(node);
                        None
                    }
                }
            })
            .collect();
        for (slot, node) in changed {
            slot.node.set(node);
        }
        // Their views went in the first pass.
        for slot in gone {
            slot.node.dispose();
        }
    }
}

/// Draws one screen and follows it.
#[component]
pub fn StreamUiView(ui: StreamUi) -> impl IntoView {
    let mounted = Mounted::new(ui.clone());
    let snapshot = ui.snapshot();
    let root = mounted.create_tree(&snapshot.root);
    let status = create_rw_signal(snapshot.status);

    // Signals made while applying an update belong to this component, not to whatever called in.
    let owner = Owner::current().expect("a component has an owner");
    let alive = Rc::new(Flag::new(true));
    let subscription = {
        let (mounted, alive) = (mounted.clone(), alive.clone());
        ui.subscribe(move |update| {
            // A subscriber called before this one may have unmounted the view.
            if !alive.get() {
                return;
            }
            let now = mounted.ui.snapshot().status;
            if status.get_untracked() != now {
                status.set(now);
            }
            with_owner(owner, || mounted.apply(update));
        })
    };
    on_cleanup(move || {
        alive.set(false);
        subscription.cancel();
    });

    let note = move || {
        let text = format_status(status.get());
        (!text.is_empty()).then(|| view! { <p class="sui-status" role="status">{text}</p> })
    };
    view! {
        <div class="sui sui-root" data-status=move || status.get().as_str()>
            {note}
            {children(&mounted, root.node)}
        </div>
    }
}

/// Mount a screen at the end of `container`. Call the result to remove it.
pub fn mount_stream_ui(container: web_sys::HtmlElement, ui: StreamUi) -> impl FnOnce() {
    let shown = create_rw_signal(true);
    mount_to(container, move || {
        view! { <Show when=move || shown.get()><StreamUiView ui=ui.clone()/></Show> }
    });
    move || shown.set(false)
}

fn children(mounted: &Mounted, node: RwSignal<Rc<Node>>) -> impl IntoView {
    let list = mounted.clone();
    let each = move || {
        let slots = list.slots.borrow();
        node.with(|node| {
            node.children
                .iter()
                .filter_map(|child| slots.get(&child.id).copied())
                .collect::<Vec<_>>()
        })
    };
    let mounted = mounted.clone();
    view! { <For each=each key=|slot| slot.serial children=move |slot| draw(&mounted, slot.node)/> }
}

/// Part of a node's props, which tells its dependents only when that part changes.
fn prop<T: PartialEq + 'static>(node: RwSignal<Rc<Node>>, read: impl Fn(&Props) -> T + 'static) -> Memo<T> {
    create_memo(move |_| node.with(|node| read(&node.props)))
}

fn text(node: RwSignal<Rc<Node>>, name: &'static str) -> Memo<String> {
    prop(node, move |props| props.text(name).to_string())
}

/// A part with nothing to show is hidden.
macro_rules! part {
    ($tag:ident, $class:literal, $text:expr) => {{
        let text = $text;
        view! { <$tag class=$class hidden=move || text.with(String::is_empty)>{move || text.get()}</$tag> }
    }};
}

fn strings(props: &Props, name: &str) -> Vec<Rc<str>> {
    match props.get(name) {
        Some(Value::Strings(Some(items))) => items.to_vec(),
        _ => Vec::new(),
    }
}

/// `count` children made by index. Lists only grow, shrink at the end or are replaced, so an
/// item's view is kept and its memo decides whether to rewrite it.
fn indexed<V: IntoView + 'static>(count: impl Fn() -> usize + 'static, item: impl Fn(usize) -> V + 'static) -> impl IntoView {
    view! { <For each=move || 0..count() key=|index| *index children=item/> }
}

/// A node's view. Its type never changes, so it is decided once.
fn draw(mounted: &Mounted, node: RwSignal<Rc<Node>>) -> View {
    let (kind, id) = node.with_untracked(|node| (node.kind, node.id.clone()));
    match kind {
        "layout" => layout(mounted, &id, node),
        "text" => paragraph(node),
        "list" => list(node),
        "table" => table(node),
        "metric" => metric(node),
        "button" => button(mounted, id, node),
        "slider" => slider(mounted, id, node),
        "select" => select(mounted, id, node),
        "image" => image(node),
        "product" => product(mounted, id, node),
        _ => view! { <div class="sui-unknown">{children(mounted, node)}</div> }.into_view(),
    }
}

fn layout(mounted: &Mounted, id: &str, node: RwSignal<Rc<Node>>) -> View {
    let (variant, direction, gap) = (text(node, "variant"), text(node, "direction"), text(node, "gap"));
    let columns = prop(node, |props| format_cell(&Cell::Number(props.number("columns"))));
    let title = text(node, "title");
    let title_id = mounted.dom_id(id, "title");
    let labelled_by = title_id.clone();
    view! {
        <div
            class="sui-layout"
            data-variant=move || variant.get()
            data-direction=move || direction.get()
            data-gap=move || gap.get()
            role=move || title.with(|t| !t.is_empty()).then_some("group")
            aria-labelledby=move || title.with(|t| !t.is_empty()).then(|| labelled_by.clone())
        >
            <h3 class="sui-layout__title" id=title_id hidden=move || title.with(String::is_empty)>{move || title.get()}</h3>
            <div class="sui-layout__body" style=("--sui-columns", move || columns.get())>{children(mounted, node)}</div>
        </div>
    }
    .into_view()
}

fn paragraph(node: RwSignal<Rc<Node>>) -> View {
    let (variant, tone, body) = (text(node, "variant"), text(node, "tone"), text(node, "text"));
    macro_rules! tag {
        ($tag:ident, $variant:literal) => {
            view! { <$tag class="sui-text" data-variant=$variant data-tone=move || tone.get()>{move || body.get()}</$tag> }
                .into_view()
        };
    }
    // The tag depends on the variant: a new element, in the same place, when it changes.
    (move || match variant.get().as_str() {
        "heading" => tag!(h2, "heading"),
        "subheading" => tag!(h3, "subheading"),
        "caption" => tag!(small, "caption"),
        _ => tag!(p, "body"),
    })
    .into_view()
}

fn list(node: RwSignal<Rc<Node>>) -> View {
    let ordered = prop(node, |props| props.flag("ordered"));
    let items = prop(node, |props| strings(props, "items"));
    let entries = move || {
        indexed(
            move || items.with(Vec::len),
            move |i| {
                let item = create_memo(move |_| items.with(|all| all.get(i).map(ToString::to_string)));
                view! { <li>{move || item.get()}</li> }
            },
        )
    };
    (move || {
        if ordered.get() {
            view! { <ol class="sui-list">{entries()}</ol> }.into_view()
        } else {
            view! { <ul class="sui-list">{entries()}</ul> }.into_view()
        }
    })
    .into_view()
}

fn table(node: RwSignal<Rc<Node>>) -> View {
    let caption = text(node, "caption");
    let columns = prop(node, |props| strings(props, "columns"));
    let rows = prop(node, |props| match props.get("rows") {
        Some(Value::Rows(Some(rows))) => rows.to_vec(),
        _ => Vec::<Row>::new(),
    });
    let header = indexed(
        move || columns.with(Vec::len),
        move |i| {
            let name = create_memo(move |_| columns.with(|all| all.get(i).map(ToString::to_string)));
            view! { <th scope="col">{move || name.get()}</th> }
        },
    );
    let body = indexed(
        move || rows.with(Vec::len),
        move |r| {
            let row = create_memo(move |_| rows.with(|all| all.get(r).cloned()));
            // With no columns, every cell of the row; else as many as there are columns.
            let width = create_memo(move |_| match columns.with(Vec::len) {
                0 => row.with(|row| row.as_ref().map_or(0, |row| row.len())),
                count => count,
            });
            let cells = indexed(
                move || width.get(),
                move |c| {
                    let cell = create_memo(move |_| {
                        row.with(|row| row.as_ref().and_then(|row| row.get(c)).map_or_else(String::new, format_cell))
                    });
                    view! { <td>{move || cell.get()}</td> }
                },
            );
            view! { <tr>{cells}</tr> }
        },
    );
    view! {
        <div class="sui-table">
            <table>
                <caption hidden=move || caption.with(String::is_empty)>{move || caption.get()}</caption>
                <thead hidden=move || columns.with(Vec::is_empty)><tr>{header}</tr></thead>
                <tbody>{body}</tbody>
            </table>
        </div>
    }
    .into_view()
}

fn metric(node: RwSignal<Rc<Node>>) -> View {
    let trend = text(node, "trend");
    let value = prop(node, |props| match props.cell("value") {
        Cell::Null => "—".to_string(),
        cell => format_cell(&cell),
    });
    view! {
        <div class="sui-metric" data-trend=move || trend.get()>
            {part!(p, "sui-metric__label", text(node, "label"))}
            <p class="sui-metric__figure">
                <span class="sui-metric__value">{move || value.get()}</span>
                " "
                {part!(span, "sui-metric__unit", text(node, "unit"))}
            </p>
            {part!(p, "sui-metric__delta", text(node, "delta"))}
        </div>
    }
    .into_view()
}

fn button(mounted: &Mounted, id: Rc<str>, node: RwSignal<Rc<Node>>) -> View {
    let ui = mounted.ui.clone();
    let (variant, label, action) = (text(node, "variant"), text(node, "label"), text(node, "action"));
    let disabled = prop(node, |props| props.flag("disabled"));
    let name = move || {
        label.with(String::is_empty).then(|| {
            let action = action.get();
            if action.is_empty() {
                "Button".to_string()
            } else {
                action
            }
        })
    };
    view! {
        <button
            type="button"
            class="sui-button"
            data-variant=move || variant.get()
            aria-label=name
            disabled=move || disabled.get()
            on:click=move |_| drop(ui.press(&id))
        >
            {move || label.get()}
        </button>
    }
    .into_view()
}

/// The `div` and `label` of a slider or select.
fn control(class: &'static str, control_id: String, label: Memo<String>, inside: impl IntoView) -> View {
    view! {
        <div class=class>
            <label class="sui-label" for=control_id hidden=move || label.with(String::is_empty)>{move || label.get()}</label>
            {inside}
        </div>
    }
    .into_view()
}

fn set_attr(element: &web_sys::Element, name: &str, value: Option<&str>) {
    let current = element.get_attribute(name);
    if current.as_deref() == value {
        return;
    }
    // Neither call can fail for these fixed names.
    let _ = match value {
        Some(value) => element.set_attribute(name, value),
        None => element.remove_attribute(name),
    };
}

fn shown_value(node: RwSignal<Rc<Node>>) -> Memo<String> {
    create_memo(move |_| {
        node.with(|node| match &node.value {
            Some(ControlValue::Number(number)) => format_cell(&Cell::Number(*number)),
            Some(ControlValue::Text(text)) => text.clone(),
            None => String::new(),
        })
    })
}

fn slider(mounted: &Mounted, id: Rc<str>, node: RwSignal<Rc<Node>>) -> View {
    let ui = mounted.ui.clone();
    let label = text(node, "label");
    let value = shown_value(node);
    let range = prop(node, |props| {
        ["min", "max", "step"].map(|name| format_cell(&Cell::Number(props.number(name))))
    });
    let control_id = mounted.dom_id(&id, "control");

    let input: HtmlElement<html::Input> = view! { <input class="sui-range" type="range" id=control_id.clone()/> };
    let element: web_sys::HtmlInputElement = (*input).clone();
    let input = input.on(ev::input, move |_| {
        if let Ok(number) = element.value().parse() {
            ui.set_value(&id, ControlValue::Number(number));
        }
    });
    let element: web_sys::HtmlInputElement = (*input).clone();
    // One effect, for the order: the range first, or the browser clamps the value to the old one.
    create_render_effect(move |_| {
        let name = label.with(String::is_empty).then_some("Value");
        set_attr(&element, "aria-label", name);
        let [min, max, step] = range.get();
        set_attr(&element, "min", Some(&min));
        set_attr(&element, "max", Some(&max));
        set_attr(&element, "step", Some(&step));
        let value = value.get();
        if element.value() != value {
            element.set_value(&value);
        }
    });

    let output = view! { <span class="sui-output" aria-hidden="true">{move || value.get()}</span> };
    control("sui-control sui-slider", control_id, label, view! { {output} {input} })
}

/// Make the `select` hold these options, patching the ones it has.
fn write_options(select: &web_sys::HtmlSelectElement, wanted: &[(String, String)]) {
    let children = select.children();
    while children.length() as usize > wanted.len() {
        if let Some(last) = select.last_element_child() {
            last.remove();
        }
    }
    for (i, (value, label)) in wanted.iter().enumerate() {
        let existing = children.item(i as u32);
        let is_new = existing.is_none();
        let option = existing.unwrap_or_else(|| document().create_element("option").expect("an option"));
        if option.text_content().as_deref() != Some(label) {
            option.set_text_content(Some(label));
        }
        set_attr(&option, "value", Some(value));
        if is_new {
            let _ = select.append_child(option.unchecked_ref::<web_sys::Node>());
        }
    }
}

fn select(mounted: &Mounted, id: Rc<str>, node: RwSignal<Rc<Node>>) -> View {
    let ui = mounted.ui.clone();
    let label = text(node, "label");
    let placeholder = text(node, "placeholder");
    let value = shown_value(node);
    let options = prop(node, |props| match props.get("options") {
        Some(Value::Options(Some(options))) => options.iter().map(|o| (o.value.to_string(), o.label.to_string())).collect(),
        _ => Vec::new(),
    });
    let control_id = mounted.dom_id(&id, "control");

    let select: HtmlElement<html::Select> = view! { <select class="sui-input" id=control_id.clone()></select> };
    let element: web_sys::HtmlSelectElement = (*select).clone();
    let select = select.on(ev::change, move |_| {
        ui.set_value(&id, ControlValue::Text(element.value()));
    });
    let element: web_sys::HtmlSelectElement = (*select).clone();
    // One effect, for the order: a value that is not offered yet cannot be selected.
    create_render_effect(move |_| {
        let placeholder = placeholder.get();
        let fallback = if placeholder.is_empty() { "Choose" } else { &placeholder };
        set_attr(&element, "aria-label", label.with(String::is_empty).then_some(fallback));
        let mut wanted = vec![(String::new(), placeholder.clone())];
        options.with(|options: &Vec<(String, String)>| wanted.extend_from_slice(options));
        write_options(&element, &wanted);
        let value = value.get();
        if element.value() != value {
            element.set_value(&value);
        }
    });

    control("sui-control sui-select", control_id, label, select)
}

fn image(node: RwSignal<Rc<Node>>) -> View {
    let (aspect, src, alt) = (text(node, "aspect"), text(node, "src"), text(node, "alt"));
    view! {
        <div class="sui-media sui-image" data-aspect=move || aspect.get()>
            // The referrer policy has to be there before the first `src`.
            <img
                referrerpolicy="no-referrer"
                alt=move || alt.get()
                src=move || src.with(|src| (!src.is_empty()).then(|| src.clone()))
            />
        </div>
    }
    .into_view()
}

fn product(mounted: &Mounted, id: Rc<str>, node: RwSignal<Rc<Node>>) -> View {
    let ui = mounted.ui.clone();
    let name = text(node, "name");
    let name_id = mounted.dom_id(&id, "name");
    let picture = text(node, "image");
    let rating = prop(node, |props| {
        props.optional_number("rating").map(|r| format_cell(&Cell::Number(r)))
    });
    let price = prop(node, |props| {
        props
            .optional_number("price")
            .map_or_else(String::new, |price| format_price(price, &props.text("currency")))
    });
    let button_label = text(node, "buttonLabel");
    let id_or_none = {
        let name_id = name_id.clone();
        create_memo(move |_| name.with(|name| !name.is_empty()).then(|| name_id.clone()))
    };
    view! {
        <article class="sui-product" aria-labelledby=move || id_or_none.get()>
            <div class="sui-media sui-product__media" hidden=move || picture.with(String::is_empty)>
                <img
                    referrerpolicy="no-referrer"
                    alt=""
                    src=move || picture.with(|src| (!src.is_empty()).then(|| src.clone()))
                />
            </div>
            {part!(span, "sui-product__badge", text(node, "badge"))}
            <h4 class="sui-product__name" id=name_id hidden=move || name.with(String::is_empty)>{move || name.get()}</h4>
            <span
                class="sui-product__rating"
                role="img"
                hidden=move || rating.with(Option::is_none)
                aria-label=move || rating.get().map(|rating| format!("Rated {rating} out of 5"))
            >
                {move || rating.get().map(|rating| format!("★ {rating}"))}
            </span>
            {part!(p, "sui-product__description", text(node, "description"))}
            <div class="sui-product__footer">
                <span class="sui-product__price" hidden=move || price.with(String::is_empty)>{move || price.get()}</span>
                <button
                    type="button"
                    class="sui-button"
                    data-variant="primary"
                    aria-describedby=move || id_or_none.get()
                    hidden=move || button_label.with(String::is_empty)
                    on:click=move |_| drop(ui.press(&id))
                >
                    {move || button_label.get()}
                </button>
            </div>
        </article>
    }
    .into_view()
}
