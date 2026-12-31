//! The harness page: replays a recording into the Leptos renderer, and lets the browser tests
//! drive the store through `window.lab`.
//!
//!   ?fixture=<name>  ?speed=0.25|…|max  ?autoplay=0  ?mount=0
//!
//! `?embed=<origin>` is for a page of that origin which shows this one in a frame, as
//! `apps/gen-ui-lab` does (its `src/embed.ts` has the protocol): the header is hidden, the status
//! and actions are posted to it, and it drives Speed and Replay.

use gloo_timers::callback::Timeout;
use js_sys::{Function, Object, Reflect};
use leptos::{document, window};
use serde_json::{json, Value};
use std::{
    cell::{Cell, RefCell},
    rc::Rc,
};
use stream_ui_leptos::{mount_stream_ui, ControlValue, EndStatus, Interaction, StreamUi, Subscription};
use wasm_bindgen::{closure::Closure, JsCast, JsValue};

const FIXTURES: [(&str, &str); 4] = [
    (
        "product-advisor",
        include_str!("../../stream-ui/fixtures/product-advisor.json"),
    ),
    (
        "sales-dashboard",
        include_str!("../../stream-ui/fixtures/sales-dashboard.json"),
    ),
    ("messy", include_str!("../../stream-ui/fixtures/messy.json")),
    ("stress-catalog", include_str!("../../stream-ui/fixtures/stress-catalog.json")),
];

/// The actions this host knows. Anything else is shown, never performed.
const KNOWN_ACTIONS: [&str; 4] = ["add-to-cart", "add-bundle", "save", "draft-po"];

fn element<T: JsCast>(id: &str) -> T {
    document().get_element_by_id(id).expect(id).unchecked_into()
}

/// Keep a JavaScript function for as long as the page: the harness never needs one freed.
fn export<T: ?Sized + wasm_bindgen::closure::WasmClosure>(object: &Object, name: &str, closure: Closure<T>) {
    Reflect::set(object, &name.into(), &closure.into_js_value()).expect("a plain object");
}

/// A screen being replayed. Replaced as a whole by Replay.
struct Run {
    ui: StreamUi,
    unmount: Option<Box<dyn FnOnce()>>,
    heard: Rc<RefCell<Vec<Value>>>,
    listening: Vec<Subscription>,
    /// The timer of the next chunk. Dropping it cancels.
    timer: Option<Timeout>,
    next: usize,
}

struct Page {
    name: &'static str,
    /// `(at, data)` of the chosen recording.
    chunks: Vec<(u32, String)>,
    mount: bool,
    run: RefCell<Run>,
    started: Cell<bool>,
}

/// The origin of the page embedding this one, if `?embed=` named one.
fn host() -> Option<String> {
    let query = window().location().search().unwrap_or_default();
    web_sys::UrlSearchParams::new_with_str(&query).ok()?.get("embed")
}

/// Tell the embedding page, and only a page of the origin it gave.
fn post(mut message: Value) {
    let (Some(host), Ok(Some(parent))) = (host(), window().parent()) else {
        return;
    };
    message["from"] = "stream-ui-harness".into();
    let message = js_sys::JSON::parse(&message.to_string()).expect("JSON");
    // Fails only for an origin that is not one, and then nobody is listening.
    let _ = parent.post_message(&message, &host);
}

fn show_status(page: &Page) {
    let (snapshot, next) = {
        let run = page.run.borrow();
        (run.ui.snapshot(), run.next)
    };
    let text = format!(
        "{} · {} · {next}/{} chunks · {} diagnostics",
        page.name,
        snapshot.status.as_str(),
        page.chunks.len(),
        snapshot.diagnostics.len()
    );
    element::<web_sys::HtmlElement>("status").set_text_content(Some(&text));
    post(json!({
        "type": "state",
        "status": snapshot.status.as_str(),
        "fed": next,
        "total": page.chunks.len(),
        "diagnostics": snapshot.diagnostics.len(),
    }));
}

fn new_run(mount: bool) -> Run {
    let ui = StreamUi::new();
    let heard: Rc<RefCell<Vec<Value>>> = Default::default();
    let sink = heard.clone();
    let listening = vec![ui.on_interaction(move |interaction| {
        sink.borrow_mut().push(interaction.to_json());
        if let Interaction::Action { node_id, action, .. } = interaction {
            post(json!({ "type": "action", "nodeId": node_id, "action": action }));
            let known = if KNOWN_ACTIONS.contains(&action.as_str()) {
                ""
            } else {
                " (unknown to this host, nothing done)"
            };
            let action = if action.is_empty() { "(none)" } else { action };
            element::<web_sys::HtmlElement>("action").set_text_content(Some(&format!("Action: {action} from {node_id}{known}")));
        }
    })];
    let unmount = mount.then(|| Box::new(mount_stream_ui(element("stage"), ui.clone())) as Box<dyn FnOnce()>);
    Run {
        ui,
        unmount,
        heard,
        listening,
        timer: None,
        next: 0,
    }
}

fn speed() -> f64 {
    let value = element::<web_sys::HtmlSelectElement>("speed").value();
    if value == "max" {
        f64::INFINITY
    } else {
        value.parse().unwrap_or(1.0)
    }
}

/// Deliver the next chunk after its recorded gap, then the one after that.
fn schedule(page: Rc<Page>) {
    let next = page.run.borrow().next;
    let Some(&(at, _)) = page.chunks.get(next) else {
        let ui = page.run.borrow().ui.clone();
        ui.end(EndStatus::Done);
        return show_status(&page);
    };
    let since = next.checked_sub(1).map_or(0, |before| page.chunks[before].0);
    let wait = (f64::from(at - since) / speed()) as u32;
    let later = page.clone();
    let timer = Timeout::new(wait, move || {
        let ui = {
            let mut run = later.run.borrow_mut();
            run.next += 1;
            run.ui.clone()
        };
        ui.push(&later.chunks[next].1);
        show_status(&later);
        schedule(later);
    });
    page.run.borrow_mut().timer = Some(timer);
}

fn replay(page: &Rc<Page>) {
    if page.started.replace(true) {
        let old = {
            let mut run = page.run.borrow_mut();
            run.timer = None;
            run.listening.drain(..).for_each(Subscription::cancel);
            run.unmount.take()
        };
        if let Some(unmount) = old {
            unmount();
        }
        element::<web_sys::HtmlElement>("stage").set_text_content(None);
        element::<web_sys::HtmlElement>("action").set_text_content(None);
        let fresh = new_run(page.mount);
        *page.run.borrow_mut() = fresh;
    }
    show_status(page);
    schedule(page.clone());
}

/// Take `{type: "speed"}` and `{type: "replay"}` from the embedding page.
fn listen(page: &Rc<Page>, host: String) {
    let page = page.clone();
    let heard = Closure::<dyn Fn(web_sys::MessageEvent)>::new(move |event: web_sys::MessageEvent| {
        let parent = window().parent().ok().flatten().map(JsValue::from);
        if event.origin() != host || event.source().map(JsValue::from) != parent {
            return;
        }
        let field = |name: &str| Reflect::get(&event.data(), &name.into()).ok().and_then(|v| v.as_string());
        match field("type").as_deref() {
            Some("replay") => replay(&page),
            Some("speed") => {
                let Some(speed) = field("speed") else { return };
                let select: web_sys::HtmlSelectElement = element("speed");
                select.set_value(&speed);
                if select.value().is_empty() {
                    select.set_value("1");
                }
                // The chunk being waited for is timed again, at the new speed.
                let playing = {
                    let run = page.run.borrow();
                    run.timer.is_some() && run.ui.snapshot().status.as_str() == "streaming"
                };
                if playing {
                    schedule(page.clone());
                }
            }
            _ => {}
        }
    });
    window()
        .add_event_listener_with_callback("message", heard.into_js_value().unchecked_ref())
        .expect("window");
}

/// `window.lab`: the store by hand, with JSON as text.
fn expose(page: &Rc<Page>) {
    let lab = Object::new();
    let ui = {
        let page = page.clone();
        move || page.run.borrow().ui.clone()
    };

    let get = ui.clone();
    export(
        &lab,
        "push",
        Closure::<dyn Fn(String) -> String>::new(move |text: String| get().push(&text).to_json().to_string()),
    );
    let get = ui.clone();
    export(
        &lab,
        "end",
        Closure::<dyn Fn(String) -> String>::new(move |status: String| {
            get().end(EndStatus::parse(&status).expect("a status")).to_json().to_string()
        }),
    );
    let get = ui.clone();
    export(
        &lab,
        "reopen",
        Closure::<dyn Fn() -> String>::new(move || get().reopen().to_json().to_string()),
    );
    let get = ui.clone();
    export(
        &lab,
        "setValue",
        Closure::<dyn Fn(String, JsValue)>::new(move |id: String, value: JsValue| {
            let value = value
                .as_string()
                .map(ControlValue::Text)
                .or_else(|| value.as_f64().map(ControlValue::Number));
            if let Some(value) = value {
                get().set_value(&id, value);
            }
        }),
    );
    let get = ui.clone();
    export(
        &lab,
        "press",
        Closure::<dyn Fn(String)>::new(move |id: String| drop(get().press(&id))),
    );
    let get = ui.clone();
    export(
        &lab,
        "snapshot",
        Closure::<dyn Fn() -> String>::new(move || get().snapshot().to_json().to_string()),
    );
    let heard = page.clone();
    export(
        &lab,
        "heard",
        Closure::<dyn Fn() -> String>::new(move || json!(*heard.run.borrow().heard.borrow()).to_string()),
    );
    let get = ui.clone();
    export(
        &lab,
        "subscribe",
        Closure::<dyn Fn(Function)>::new(move |listener: Function| {
            // Kept for the life of the page: dropping the handle does not unsubscribe.
            get().subscribe(move |update| drop(listener.call1(&JsValue::NULL, &update.to_json().to_string().into())));
        }),
    );
    let get = ui;
    export(
        &lab,
        "mount",
        Closure::<dyn Fn(String) -> JsValue>::new(move |id: String| Closure::once_into_js(mount_stream_ui(element(&id), get()))),
    );
    Reflect::set(&window(), &"lab".into(), &lab).expect("window");
}

fn main() {
    console_error_panic_hook::set_once();
    let query = window().location().search().unwrap_or_default();
    let params = web_sys::UrlSearchParams::new_with_str(&query).expect("a query string");

    let wanted = params.get("fixture");
    let (name, recording) = FIXTURES
        .into_iter()
        .find(|(name, _)| Some(*name) == wanted.as_deref())
        .unwrap_or(FIXTURES[0]);
    let recording: Value = serde_json::from_str(recording).expect("a recording");
    let chunks = recording["chunks"]
        .as_array()
        .expect("chunks")
        .iter()
        .map(|c| {
            (
                c["at"].as_u64().expect("at") as u32,
                c["data"].as_str().expect("data").to_string(),
            )
        })
        .collect();

    let picker: web_sys::HtmlSelectElement = element("fixture");
    for (fixture, _) in FIXTURES {
        let option = document().create_element("option").expect("an option");
        option.set_text_content(Some(fixture));
        picker.append_child(&option).expect("append");
    }
    picker.set_value(name);
    let changed = picker.clone();
    let choose = Closure::<dyn Fn()>::new(move || {
        let _ = window().location().set_search(&format!("fixture={}", changed.value()));
    });
    picker.set_onchange(Some(choose.into_js_value().unchecked_ref()));

    if let Some(wanted) = params.get("speed") {
        let select: web_sys::HtmlSelectElement = element("speed");
        select.set_value(&wanted);
        if select.value().is_empty() {
            select.set_value("1");
        }
    }

    let mount = params.get("mount").as_deref() != Some("0");
    let page = Rc::new(Page {
        name,
        chunks,
        mount,
        run: RefCell::new(new_run(mount)),
        started: Cell::new(false),
    });
    let again = page.clone();
    let click = Closure::<dyn Fn()>::new(move || replay(&again));
    element::<web_sys::HtmlElement>("replay").set_onclick(Some(click.into_js_value().unchecked_ref()));

    if let Some(host) = host() {
        let body = document().body().expect("a body");
        body.set_class_name("embedded");
        // The page around the frame has a `main` too, and two landmarks of a kind need names.
        let stage: web_sys::Element = element("stage");
        stage.set_attribute("aria-label", "Leptos screen").expect("an attribute");
        listen(&page, host);
    }
    show_status(&page);
    expose(&page);
    if params.get("autoplay").as_deref() != Some("0") {
        replay(&page);
    }
}
