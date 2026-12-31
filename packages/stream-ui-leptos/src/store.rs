//! The parser and the tree it builds: a port of `@techstore/stream-ui`'s `stream.ts`. It holds
//! no listeners; `ui.rs` adds those.

use crate::{
    json::{self, Json},
    lines::{Line, LineSplitter},
    schema::{schema, Cell, Component, Note, Value},
};
use std::{
    cell::RefCell,
    collections::{BTreeMap, HashMap},
    rc::Rc,
};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Status {
    Streaming,
    Done,
    Failed,
    Cancelled,
    Truncated,
}

impl Status {
    pub fn as_str(self) -> &'static str {
        match self {
            Status::Streaming => "streaming",
            Status::Done => "done",
            Status::Failed => "failed",
            Status::Cancelled => "cancelled",
            Status::Truncated => "truncated",
        }
    }
}

/// How a stream stopped. Only `Done` means that the screen is complete.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum EndStatus {
    Done,
    Failed,
    Cancelled,
    Truncated,
}

impl EndStatus {
    pub fn parse(text: &str) -> Option<Self> {
        Some(match text {
            "done" => Self::Done,
            "failed" => Self::Failed,
            "cancelled" => Self::Cancelled,
            "truncated" => Self::Truncated,
            _ => return None,
        })
    }
}

impl From<EndStatus> for Status {
    fn from(end: EndStatus) -> Self {
        match end {
            EndStatus::Done => Status::Done,
            EndStatus::Failed => Status::Failed,
            EndStatus::Cancelled => Status::Cancelled,
            EndStatus::Truncated => Status::Truncated,
        }
    }
}

/// What a control holds: a slider's number or a select's option.
#[derive(Clone, Debug, PartialEq)]
pub enum ControlValue {
    Number(f64),
    Text(String),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Diagnostic {
    /// 1-based line of the stream.
    pub line: u64,
    pub code: &'static str,
    pub message: String,
}

/// What the user did on a screen, for the host to send on.
#[derive(Clone, Debug, PartialEq)]
pub enum Interaction {
    /// A slider or select was changed. `value` is what the control now shows.
    Change {
        screen_id: String,
        node_id: String,
        value: ControlValue,
    },
    /// A button or a product's button was pressed. `values` holds every control on the screen,
    /// in document order.
    Action {
        screen_id: String,
        node_id: String,
        action: String,
        values: Vec<(String, ControlValue)>,
    },
}

/// A node's props, in schema order, every one present. An unknown node has `sourceType` only,
/// and the root none.
#[derive(Debug, Default, PartialEq)]
pub struct Props(pub(crate) Vec<(&'static str, Value)>);

impl Props {
    pub fn get(&self, name: &str) -> Option<&Value> {
        self.0.iter().find(|(key, _)| *key == name).map(|(_, value)| value)
    }

    pub fn iter(&self) -> impl Iterator<Item = (&'static str, &Value)> {
        self.0.iter().map(|(name, value)| (*name, value))
    }

    pub fn text(&self, name: &str) -> Rc<str> {
        match self.get(name) {
            Some(Value::Text(text)) => text.clone(),
            _ => "".into(),
        }
    }

    pub fn flag(&self, name: &str) -> bool {
        matches!(self.get(name), Some(Value::Bool(true)))
    }

    pub fn number(&self, name: &str) -> f64 {
        match self.get(name) {
            Some(Value::Number(number)) => *number,
            _ => 0.0,
        }
    }

    pub fn optional_number(&self, name: &str) -> Option<f64> {
        match self.get(name) {
            Some(Value::OptionalNumber(number)) => *number,
            _ => None,
        }
    }

    pub fn cell(&self, name: &str) -> Cell {
        match self.get(name) {
            Some(Value::Cell(cell)) => cell.clone(),
            _ => Cell::Null,
        }
    }
}

/// An immutable node. One that did not change, and has no changed descendant, is the same `Rc`
/// as before.
#[derive(Debug, PartialEq)]
pub struct Node {
    pub id: Rc<str>,
    /// A component name, `root` or `unknown`.
    pub kind: &'static str,
    pub props: Rc<Props>,
    pub children: Vec<Rc<Node>>,
    /// What a slider or select shows.
    pub value: Option<ControlValue>,
}

#[derive(Debug, PartialEq)]
pub struct Snapshot {
    pub revision: u64,
    pub status: Status,
    /// What the stream's `screen` line called it, or `""`.
    pub screen_id: String,
    pub root: Rc<Node>,
    pub diagnostics: Vec<Diagnostic>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Cause {
    Stream,
    User,
}

/// The ids that changed in one commit. Apply `removed` first, then `added`, then `updated`.
#[derive(Clone, Debug, PartialEq)]
pub struct Update {
    pub revision: u64,
    pub cause: Cause,
    /// New nodes, parents before their children.
    pub added: Vec<String>,
    /// Nodes whose props, value or list of children changed.
    pub updated: Vec<String>,
    /// Nodes that are gone, including descendants.
    pub removed: Vec<String>,
}

/// A set that remembers the order of insertion, as JavaScript's does.
#[derive(Default)]
struct OrderedSet {
    next: u64,
    at: HashMap<String, u64>,
    order: BTreeMap<u64, String>,
}

impl OrderedSet {
    fn insert(&mut self, id: &str) {
        if !self.at.contains_key(id) {
            self.next += 1;
            self.at.insert(id.into(), self.next);
            self.order.insert(self.next, id.into());
        }
    }

    fn contains(&self, id: &str) -> bool {
        self.at.contains_key(id)
    }

    fn remove(&mut self, id: &str) -> bool {
        match self.at.remove(id) {
            Some(at) => self.order.remove(&at).is_some(),
            None => false,
        }
    }

    fn is_empty(&self) -> bool {
        self.at.is_empty()
    }

    fn take(&mut self) -> Vec<String> {
        self.at.clear();
        std::mem::take(&mut self.order).into_values().collect()
    }
}

#[derive(Clone, Copy)]
enum Type {
    Root,
    Unknown,
    Component(&'static Component),
}

impl Type {
    fn name(self) -> &'static str {
        match self {
            Type::Root => "root",
            Type::Unknown => "unknown",
            Type::Component(component) => &component.name,
        }
    }

    fn is_container(self) -> bool {
        match self {
            Type::Root | Type::Unknown => true,
            Type::Component(component) => component.container,
        }
    }
}

struct Entry {
    id: Rc<str>,
    kind: Type,
    parent: Option<usize>,
    depth: usize,
    children: Vec<usize>,
    props: Rc<Props>,
    /// Set once the user has touched the control.
    chosen: Option<ControlValue>,
    /// Cached public node; cleared when this entry or a descendant changes.
    node: RefCell<Option<Rc<Node>>>,
}

const ROOT: usize = 0;

fn is_id(id: &str) -> bool {
    (1..=64).contains(&id.len()) && id.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/// The first 64 UTF-16 units, as `String.slice` counts.
fn shorten(text: &str) -> String {
    let mut units = 0;
    let mut out = String::new();
    for c in text.chars() {
        units += c.len_utf16();
        if units > 64 {
            // JavaScript would keep half of a surrogate pair here.
            if units == 65 && c.len_utf16() == 2 {
                out.push(char::REPLACEMENT_CHARACTER);
            }
            break;
        }
        out.push(c);
    }
    out
}

/// A wire value quoted in a message, or its JavaScript `typeof`.
fn quote(value: Option<&Json>) -> String {
    let kind = match value {
        Some(Json::String(text)) => return format!("\"{}\"", shorten(text)),
        Some(Json::Bool(_)) => "boolean",
        Some(Json::Number(_)) => "number",
        Some(Json::Null | Json::Array(_) | Json::Object(_)) => "object",
        None => "undefined",
    };
    format!("({kind})")
}

fn clamp(value: f64, min: f64, max: f64) -> f64 {
    value.min(min.max(max)).max(min)
}

fn offers(props: &Props, value: &str) -> bool {
    matches!(props.get("options"), Some(Value::Options(Some(options))) if options.iter().any(|o| &*o.value == value))
}

/// The value a control shows: the user's choice if it is still possible, else the stream's.
fn value_of(entry: &Entry) -> Option<ControlValue> {
    let props = &entry.props;
    match entry.kind.name() {
        "slider" => {
            let chosen = match entry.chosen {
                Some(ControlValue::Number(number)) => number,
                _ => props.number("value"),
            };
            Some(ControlValue::Number(clamp(chosen, props.number("min"), props.number("max"))))
        }
        "select" => {
            if let Some(ControlValue::Text(chosen)) = &entry.chosen {
                if chosen.is_empty() || offers(props, chosen) {
                    return entry.chosen.clone();
                }
            }
            let value = props.text("value");
            let shown = if offers(props, &value) {
                value.to_string()
            } else {
                String::new()
            };
            Some(ControlValue::Text(shown))
        }
        _ => None,
    }
}

pub(crate) struct Store {
    /// A slot per node; `None` once removed. Slots are reused.
    entries: Vec<Option<Entry>>,
    free: Vec<usize>,
    ids: HashMap<Rc<str>, usize>,
    diagnostics: Vec<Diagnostic>,
    added: OrderedSet,
    updated: OrderedSet,
    removed: OrderedSet,
    /// Status or diagnostics changed.
    dirty: bool,
    lines: LineSplitter,
    line: u64,
    status: Status,
    screen_id: String,
    /// A `screen` line was refused, so what follows it is ignored without further complaint.
    refused: bool,
    snapshot: Rc<Snapshot>,
}

impl Store {
    pub fn new() -> Self {
        let id: Rc<str> = "root".into();
        let root = Entry {
            id: id.clone(),
            kind: Type::Root,
            parent: None,
            depth: 0,
            children: Vec::new(),
            props: Rc::default(),
            chosen: None,
            node: RefCell::new(None),
        };
        let empty = Rc::new(Node {
            id: id.clone(),
            kind: "root",
            props: Rc::default(),
            children: Vec::new(),
            value: None,
        });
        *root.node.borrow_mut() = Some(empty.clone());
        Store {
            entries: vec![Some(root)],
            free: Vec::new(),
            ids: HashMap::from([(id, ROOT)]),
            diagnostics: Vec::new(),
            added: OrderedSet::default(),
            updated: OrderedSet::default(),
            removed: OrderedSet::default(),
            dirty: false,
            lines: LineSplitter::new(),
            line: 0,
            status: Status::Streaming,
            screen_id: String::new(),
            refused: false,
            snapshot: Rc::new(Snapshot {
                revision: 0,
                status: Status::Streaming,
                screen_id: String::new(),
                root: empty,
                diagnostics: Vec::new(),
            }),
        }
    }

    fn entry(&self, at: usize) -> &Entry {
        self.entries[at].as_ref().expect("live entry")
    }

    fn entry_mut(&mut self, at: usize) -> &mut Entry {
        self.entries[at].as_mut().expect("live entry")
    }

    pub fn snapshot(&self) -> Rc<Snapshot> {
        self.snapshot.clone()
    }

    pub fn node(&self, id: &str) -> Option<Rc<Node>> {
        self.ids.get(id).and_then(|&at| self.entry(at).node.borrow().clone())
    }

    /// Recursion is bounded by the depth cap.
    fn build(&self, at: usize) -> Rc<Node> {
        let entry = self.entry(at);
        if let Some(node) = entry.node.borrow().as_ref() {
            return node.clone();
        }
        let node = Rc::new(Node {
            id: entry.id.clone(),
            kind: entry.kind.name(),
            props: entry.props.clone(),
            children: entry.children.iter().map(|&child| self.build(child)).collect(),
            value: value_of(entry),
        });
        *entry.node.borrow_mut() = Some(node.clone());
        node
    }

    fn touch(&mut self, at: usize) {
        let mut next = Some(at);
        while let Some(current) = next {
            let entry = self.entry(current);
            entry.node.borrow_mut().take();
            next = entry.parent;
        }
        let id = self.entry(at).id.clone();
        if !self.added.contains(&id) {
            self.updated.insert(&id);
        }
    }

    fn report(&mut self, code: &'static str, message: impl Into<String>) {
        if self.diagnostics.len() >= schema().limits.diagnostics {
            return;
        }
        self.diagnostics.push(Diagnostic {
            line: self.line,
            code,
            message: message.into(),
        });
        self.dirty = true;
    }

    /// Publish what changed. The flag says whether there is anything to tell subscribers.
    pub fn commit(&mut self, cause: Cause) -> (Update, bool) {
        let changed = self.dirty || !self.added.is_empty() || !self.updated.is_empty() || !self.removed.is_empty();
        let mut update = Update {
            revision: self.snapshot.revision,
            cause,
            added: self.added.take(),
            updated: self.updated.take(),
            removed: self.removed.take(),
        };
        if changed {
            self.dirty = false;
            update.revision += 1;
            self.snapshot = Rc::new(Snapshot {
                revision: update.revision,
                status: self.status,
                screen_id: self.screen_id.clone(),
                root: self.build(ROOT),
                diagnostics: self.diagnostics.clone(),
            });
        }
        (update, changed)
    }

    /// Store the props of an `add` or `set`. Returns whether anything changed.
    fn merge(&mut self, at: usize, raw: Option<&Json>) -> bool {
        let entry = self.entry(at);
        let Type::Component(component) = entry.kind else {
            return false;
        };
        let Some(raw) = raw else { return false };
        let id = entry.id.clone();
        let Json::Object(wanted) = raw else {
            self.report("invalid-prop", format!("\"props\" of \"{id}\" is not an object"));
            return false;
        };
        let current = entry.props.clone();
        let mut next: Option<Props> = None;
        for (key, raw) in wanted {
            let Some(index) = component.props.iter().position(|prop| prop.name == *key) else {
                self.report("unknown-prop", format!("{} has no prop \"{key}\"", component.name));
                continue;
            };
            let prop = &component.props[index];
            let message = format!("{} \"{id}\": bad value for \"{key}\"", component.name);
            let mut note = |note: Note| self.report(code_of(note), message.clone());
            let value = if *raw == Json::Null {
                Some(prop.default_value())
            } else {
                prop.read(raw, &mut note)
            };
            match value {
                None => note(Note::InvalidProp),
                Some(value) if !value.is_same(&current.0[index].1) => {
                    next.get_or_insert_with(|| Props(current.0.clone())).0[index].1 = value;
                }
                Some(_) => {}
            }
        }
        match next {
            Some(props) => {
                self.entry_mut(at).props = Rc::new(props);
                true
            }
            None => false,
        }
    }

    fn add(&mut self, op: &Json) {
        let Some(id) = op.get("id").and_then(Json::as_str).filter(|id| is_id(id) && *id != "root") else {
            return self.report("invalid-id", "\"add\" needs a new, valid \"id\"");
        };
        let Some(wanted_type) = op.get("type").and_then(Json::as_str).filter(|t| !t.is_empty()) else {
            return self.report("unknown-type", format!("\"add\" of \"{id}\" has no \"type\""));
        };

        if let Some(&at) = self.ids.get(id) {
            let entry = self.entry(at);
            let same = match entry.kind {
                Type::Unknown => *entry.props.text("sourceType") == shorten(wanted_type),
                kind => kind.name() == wanted_type,
            };
            if !same {
                let message = format!("\"{id}\" is already a {}", entry.kind.name());
                return self.report("duplicate-id", message);
            }
            if self.merge(at, op.get("props")) {
                self.touch(at);
            }
            return;
        }
        let limits = &schema().limits;
        if self.ids.len() > limits.nodes {
            return self.report("limit", format!("more than {} nodes", limits.nodes));
        }

        let mut parent = ROOT;
        if let Some(wanted) = op.get("parent") {
            let found = wanted.as_str().and_then(|name| self.ids.get(name)).copied();
            match found.filter(|&at| self.entry(at).kind.is_container()) {
                None => self.report("unknown-parent", format!("\"{id}\" has no usable parent; placed under root")),
                Some(at) if self.entry(at).depth >= limits.depth => {
                    self.report("limit", format!("\"{id}\" is nested too deeply; placed under root"))
                }
                Some(at) => parent = at,
            }
        }

        let (kind, props) = match schema().component(wanted_type) {
            Some(component) => (
                Type::Component(component),
                Props(
                    component
                        .props
                        .iter()
                        .map(|prop| (prop.name.as_str(), prop.default_value()))
                        .collect(),
                ),
            ),
            None => {
                self.report("unknown-type", format!("unknown component {}", quote(op.get("type"))));
                (
                    Type::Unknown,
                    Props(vec![("sourceType", Value::Text(shorten(wanted_type).into()))]),
                )
            }
        };
        let id: Rc<str> = id.into();
        let entry = Entry {
            id: id.clone(),
            kind,
            parent: Some(parent),
            depth: self.entry(parent).depth + 1,
            children: Vec::new(),
            props: Rc::new(props),
            chosen: None,
            node: RefCell::new(None),
        };
        let at = match self.free.pop() {
            Some(at) => {
                self.entries[at] = Some(entry);
                at
            }
            None => {
                self.entries.push(Some(entry));
                self.entries.len() - 1
            }
        };
        self.merge(at, op.get("props"));
        self.ids.insert(id.clone(), at);
        self.entry_mut(parent).children.push(at);
        self.added.insert(&id);
        self.touch(parent);
    }

    /// The node a `set`, `append` or `remove` names.
    fn find(&mut self, op: &Json) -> Option<usize> {
        let id = op.get("id");
        if id.and_then(Json::as_str) == Some("root") {
            self.report("invalid-id", "the root cannot be changed");
            return None;
        }
        let found = id.and_then(Json::as_str).and_then(|id| self.ids.get(id)).copied();
        if found.is_none() {
            self.report("unknown-id", format!("no node {}", quote(id)));
        }
        found
    }

    fn append(&mut self, op: &Json) {
        let Some(at) = self.find(op) else { return };
        let entry = self.entry(at);
        let Type::Component(component) = entry.kind else { return };
        let wanted = op.get("prop");
        let found = wanted
            .and_then(Json::as_str)
            .and_then(|name| component.props.iter().position(|p| p.name == name));
        let Some(index) = found else {
            let message = format!("{} has no prop {}", component.name, quote(wanted));
            return self.report("unknown-prop", message);
        };

        let prop = &component.props[index];
        let message = format!("{} \"{}\": bad value appended to \"{}\"", component.name, entry.id, prop.name);
        let props = entry.props.clone();
        let mut note = |note: Note| self.report(code_of(note), message.clone());
        let current = &props.0[index].1;
        let value = op
            .get("value")
            .filter(|_| prop.appendable())
            .and_then(|raw| prop.append(current, raw, &mut note));
        match value {
            None => note(Note::InvalidProp),
            Some(value) if !value.is_same(current) => {
                let mut next = Props(props.0.clone());
                next.0[index].1 = value;
                self.entry_mut(at).props = Rc::new(next);
                self.touch(at);
            }
            Some(_) => {}
        }
    }

    fn remove(&mut self, op: &Json) {
        let Some(at) = self.find(op) else { return };
        let Some(parent) = self.entry(at).parent else { return };
        self.entry_mut(parent).children.retain(|&child| child != at);
        self.touch(parent);

        // Grows while it is walked: a breadth-first list of the subtree.
        let mut doomed = vec![at];
        let mut next = 0;
        while next < doomed.len() {
            let gone = self.entries[doomed[next]].take().expect("live entry");
            doomed.extend(&gone.children);
            self.free.push(doomed[next]);
            self.ids.remove(&gone.id);
            self.updated.remove(&gone.id);
            // A node the renderer never saw is not reported as removed.
            if !self.added.remove(&gone.id) {
                self.removed.insert(&gone.id);
            }
            next += 1;
        }
    }

    /// A stream we must not draw from: keep what there is and stop reading.
    fn refuse(&mut self, code: &'static str, message: String) {
        self.report(code, message);
        self.status = Status::Failed;
        self.refused = true;
        self.dirty = true;
    }

    fn screen(&mut self, op: &Json) {
        let version = schema().version;
        if op.get("v") != Some(&Json::Number(version)) {
            return self.refuse(
                "unsupported-version",
                format!("this reader knows format version {version} only"),
            );
        }
        let Some(id) = op.get("id") else { return };
        let Some(id) = id.as_str().filter(|id| is_id(id)) else {
            return self.report("invalid-id", "\"screen\" has a bad \"id\"");
        };
        if id == self.screen_id {
            return;
        }
        if !self.screen_id.is_empty() {
            return self.refuse(
                "screen-mismatch",
                format!("this is screen \"{}\", not \"{id}\"", self.screen_id),
            );
        }
        self.screen_id = id.into();
        self.dirty = true;
    }

    /// One complete line of the stream.
    fn take(&mut self, text: Line) {
        self.line += 1;
        let Some(text) = text else {
            return self.report("limit", "line is too long");
        };
        if text.bytes().all(|b| matches!(b, b' ' | b'\t' | b'\r')) {
            return;
        }
        let Some(op) = json::parse(&text) else {
            return self.report("invalid-json", "line is not JSON");
        };
        if !matches!(op, Json::Object(_)) {
            return self.report("not-an-object", "line is not a JSON object");
        }
        match op.get("op").and_then(Json::as_str) {
            Some("screen") => self.screen(&op),
            Some("add") => self.add(&op),
            Some("set") => {
                if let Some(at) = self.find(&op) {
                    if self.merge(at, op.get("props")) {
                        self.touch(at);
                    }
                }
            }
            Some("append") => self.append(&op),
            Some("remove") => self.remove(&op),
            _ => self.report("unknown-op", format!("unknown op {}", quote(op.get("op")))),
        }
    }

    fn read(&mut self, complete: Vec<Line>) {
        for text in complete {
            // A refused `screen` line ends the reading part-way through a chunk.
            if self.status != Status::Streaming {
                return;
            }
            self.take(text);
        }
    }

    pub fn push(&mut self, chunk: &str) -> (Update, bool) {
        if !chunk.is_empty() {
            if self.status == Status::Streaming {
                let lines = self.lines.push(chunk);
                self.read(lines);
            } else if !self.refused {
                self.report("closed", "input after end() is ignored");
            }
        }
        self.commit(Cause::Stream)
    }

    pub fn end(&mut self, how: EndStatus) -> (Update, bool) {
        if self.status == Status::Streaming {
            // Half a line from a stream that did not finish is no mistake of the producer's.
            if how == EndStatus::Done {
                let lines = self.lines.end();
                self.read(lines);
            }
            // The last line may itself have failed the screen.
            if !self.refused {
                self.status = how.into();
            }
            self.dirty = true;
        }
        self.commit(Cause::Stream)
    }

    pub fn reopen(&mut self) -> (Update, bool) {
        if self.status != Status::Streaming {
            self.status = Status::Streaming;
            self.refused = false;
            self.lines = LineSplitter::new();
            self.dirty = true;
        }
        self.commit(Cause::Stream)
    }

    /// The update, whether to tell subscribers of it, and what to tell the host.
    pub fn set_value(&mut self, id: &str, value: ControlValue) -> (Update, bool, Option<Interaction>) {
        let Some(&at) = self.ids.get(id) else {
            let (update, changed) = self.commit(Cause::User);
            return (update, changed, None);
        };
        let before = value_of(self.entry(at));
        let entry = self.entry_mut(at);
        match (entry.kind.name(), &value) {
            ("slider", ControlValue::Number(number)) if number.is_finite() => {
                let chosen = clamp(*number, entry.props.number("min"), entry.props.number("max"));
                entry.chosen = Some(ControlValue::Number(chosen));
            }
            ("select", ControlValue::Text(text)) if text.is_empty() || offers(&entry.props, text) => entry.chosen = Some(value),
            _ => {}
        }
        let shown = value_of(entry);
        if shown == before {
            let (update, changed) = self.commit(Cause::User);
            return (update, changed, None);
        }
        self.touch(at);
        let (update, changed) = self.commit(Cause::User);
        let interaction = shown.map(|value| Interaction::Change {
            screen_id: self.screen_id.clone(),
            node_id: id.into(),
            value,
        });
        (update, changed, interaction)
    }

    pub fn press(&self, id: &str) -> Option<Interaction> {
        let entry = self.entry(*self.ids.get(id)?);
        let pressable = match entry.kind.name() {
            "button" => !entry.props.flag("disabled"),
            "product" => !entry.props.text("buttonLabel").is_empty(),
            _ => false,
        };
        if !pressable {
            return None;
        }
        /// Every slider and select, in document order.
        fn values(node: &Node, into: &mut Vec<(String, ControlValue)>) {
            if let Some(value) = &node.value {
                into.push((node.id.to_string(), value.clone()));
            }
            node.children.iter().for_each(|child| values(child, into));
        }
        let mut shown = Vec::new();
        values(&self.snapshot.root, &mut shown);
        Some(Interaction::Action {
            screen_id: self.screen_id.clone(),
            node_id: id.into(),
            action: entry.props.text("action").to_string(),
            values: shown,
        })
    }
}

fn code_of(note: Note) -> &'static str {
    match note {
        Note::InvalidProp => "invalid-prop",
        Note::Limit => "limit",
    }
}
