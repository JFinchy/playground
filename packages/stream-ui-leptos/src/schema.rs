//! The component set, read from `@techstore/stream-ui`'s `fixtures/schema.json`, which the
//! TypeScript table generates. Only what each prop *kind* accepts is written again here.

use crate::{json::Json, lines::exceeds};
use std::{collections::HashSet, rc::Rc, sync::OnceLock};

pub struct Limits {
    pub line: usize,
    pub nodes: usize,
    pub depth: usize,
    pub string: usize,
    pub items: usize,
    pub columns: usize,
    pub diagnostics: usize,
}

#[derive(Clone, Copy, PartialEq, Debug)]
pub enum Kind {
    String,
    Enum,
    Boolean,
    Number,
    Integer,
    PositiveNumber,
    OptionalNumber,
    Currency,
    ImageUrl,
    Cell,
    Strings,
    Rows,
    Options,
}

pub struct Prop {
    pub name: String,
    pub kind: Kind,
    default: serde_json::Value,
    values: Vec<String>,
    min: f64,
    max: f64,
}

pub struct Component {
    pub name: String,
    pub container: bool,
    pub props: Vec<Prop>,
}

pub struct Schema {
    pub version: f64,
    pub limits: Limits,
    pub components: Vec<Component>,
}

impl Schema {
    pub fn component(&self, name: &str) -> Option<&Component> {
        self.components.iter().find(|component| component.name == name)
    }
}

pub fn schema() -> &'static Schema {
    static SCHEMA: OnceLock<Schema> = OnceLock::new();
    SCHEMA.get_or_init(|| load(include_str!("../../stream-ui/fixtures/schema.json")))
}

/// Panics on a table it cannot honour: a new prop kind needs code here first.
fn load(text: &str) -> Schema {
    let table: serde_json::Value = serde_json::from_str(text).expect("schema.json");
    let limit = |name: &str| table["limits"][name].as_u64().expect("limit") as usize;
    let components = table["components"].as_object().expect("components");
    Schema {
        version: table["version"].as_f64().expect("version"),
        limits: Limits {
            line: limit("line"),
            nodes: limit("nodes"),
            depth: limit("depth"),
            string: limit("string"),
            items: limit("items"),
            columns: limit("columns"),
            diagnostics: limit("diagnostics"),
        },
        components: components
            .iter()
            .map(|(name, component)| Component {
                name: name.clone(),
                container: component["container"].as_bool().expect("container"),
                props: component["props"]
                    .as_object()
                    .expect("props")
                    .iter()
                    .map(|(name, prop)| Prop {
                        name: name.clone(),
                        kind: match prop["kind"].as_str().expect("kind") {
                            "string" => Kind::String,
                            "enum" => Kind::Enum,
                            "boolean" => Kind::Boolean,
                            "number" => Kind::Number,
                            "integer" => Kind::Integer,
                            "positive-number" => Kind::PositiveNumber,
                            "optional-number" => Kind::OptionalNumber,
                            "currency" => Kind::Currency,
                            "image-url" => Kind::ImageUrl,
                            "cell" => Kind::Cell,
                            "strings" => Kind::Strings,
                            "rows" => Kind::Rows,
                            "options" => Kind::Options,
                            other => panic!("schema.json has a prop kind this port does not know: {other}"),
                        },
                        default: prop["default"].clone(),
                        values: prop["values"]
                            .as_array()
                            .map(|values| values.iter().map(|v| v.as_str().expect("value").into()).collect())
                            .unwrap_or_default(),
                        min: prop["min"].as_f64().unwrap_or(f64::NEG_INFINITY),
                        max: prop["max"].as_f64().unwrap_or(f64::INFINITY),
                    })
                    .collect(),
            })
            .collect(),
    }
}

/// A table cell or a metric's value.
#[derive(Clone, Debug, PartialEq)]
pub enum Cell {
    Null,
    Bool(bool),
    Number(f64),
    Text(Rc<str>),
}

#[derive(Clone, Debug, PartialEq)]
pub struct Choice {
    pub value: Rc<str>,
    pub label: Rc<str>,
}

pub type Row = Rc<Vec<Cell>>;

/// An array prop. `None` is the default, empty, which every node shares: restoring it twice
/// changes nothing, while any array off the wire counts as new, as object identity does in
/// TypeScript.
pub type Array<T> = Option<Rc<Vec<T>>>;

#[derive(Clone, Debug, PartialEq)]
pub enum Value {
    /// Strings, enums, currencies and image URLs.
    Text(Rc<str>),
    Bool(bool),
    Number(f64),
    OptionalNumber(Option<f64>),
    Cell(Cell),
    Strings(Array<Rc<str>>),
    Rows(Array<Row>),
    Options(Array<Choice>),
}

impl Value {
    /// JavaScript's `===`: whether storing `other` over `self` would change nothing.
    pub fn is_same(&self, other: &Value) -> bool {
        match (self, other) {
            (Value::Strings(a), Value::Strings(b)) => a.is_none() && b.is_none(),
            (Value::Rows(a), Value::Rows(b)) => a.is_none() && b.is_none(),
            (Value::Options(a), Value::Options(b)) => a.is_none() && b.is_none(),
            _ => self == other,
        }
    }
}

/// Which note a value earned: usable only in part, or not at all.
#[derive(Clone, Copy)]
pub enum Note {
    InvalidProp,
    Limit,
}

type Notes<'a> = dyn FnMut(Note) + 'a;

fn clip(text: &str, note: &mut Notes) -> Rc<str> {
    let max = schema().limits.string;
    if !exceeds(text, max) {
        return text.into();
    }
    note(Note::Limit);
    let end = text.char_indices().nth(max).map_or(text.len(), |(at, _)| at);
    text[..end].into()
}

fn finite(raw: &Json) -> Option<f64> {
    match raw {
        Json::Number(number) if number.is_finite() => Some(*number),
        _ => None,
    }
}

fn read_cell(raw: &Json, note: &mut Notes) -> Option<Cell> {
    match raw {
        Json::String(text) => Some(Cell::Text(clip(text, note))),
        Json::Bool(flag) => Some(Cell::Bool(*flag)),
        other => finite(other).map(Cell::Number),
    }
}

fn read_string_entry(raw: &Json, note: &mut Notes) -> Option<Rc<str>> {
    raw.as_str().map(|text| clip(text, note))
}

fn read_row(raw: &Json, note: &mut Notes) -> Option<Row> {
    let Json::Array(cells) = raw else { return None };
    let max = schema().limits.columns;
    if cells.len() > max {
        note(Note::Limit);
    }
    let row = cells.iter().take(max).map(|item| match item {
        Json::Null => Cell::Null,
        item => read_cell(item, note).unwrap_or_else(|| {
            note(Note::InvalidProp);
            Cell::Null
        }),
    });
    Some(Rc::new(row.collect()))
}

fn read_choice(raw: &Json, note: &mut Notes) -> Option<Choice> {
    let (value, label) = match raw {
        Json::String(value) => (value.as_str(), None),
        object => (object.get("value")?.as_str()?, object.get("label").and_then(Json::as_str)),
    };
    if value.is_empty() {
        return None;
    }
    Some(Choice {
        value: clip(value, note),
        label: clip(label.unwrap_or(value), note),
    })
}

/// The entries of `raw` after those in `current`, deduplicated and capped. `None` if `raw` is
/// not an array.
fn read_array<T: Clone>(
    current: &Array<T>,
    raw: &Json,
    note: &mut Notes,
    entry: impl Fn(&Json, &mut Notes) -> Option<T>,
    unique: impl Fn(&mut Vec<T>, &mut Notes),
    max: usize,
) -> Option<Array<T>> {
    let Json::Array(items) = raw else { return None };
    let mut entries: Vec<T> = current.as_deref().cloned().unwrap_or_default();
    for item in items {
        match entry(item, note) {
            Some(value) => entries.push(value),
            None => note(Note::InvalidProp),
        }
    }
    unique(&mut entries, note);
    if entries.len() > max {
        note(Note::Limit);
        entries.truncate(max);
    }
    Some(Some(Rc::new(entries)))
}

fn keep_all<T>(_: &mut Vec<T>, _: &mut Notes) {}

fn unique_choices(entries: &mut Vec<Choice>, note: &mut Notes) {
    let mut seen = HashSet::new();
    entries.retain(|choice| {
        let first = seen.insert(choice.value.clone());
        if !first {
            note(Note::InvalidProp);
        }
        first
    });
}

fn is_currency(text: &str) -> bool {
    text.len() == 3 && text.bytes().all(|b| b.is_ascii_uppercase())
}

/// `""`, an `http(s)` URL, a same-origin path or a raster `data:` URL.
fn is_safe_image_url(url: &str) -> bool {
    if url.is_empty() {
        return true;
    }
    if let Some(rest) = url.strip_prefix("data:image/") {
        let Some((kind, data)) = rest.split_once(";base64,") else {
            return false;
        };
        let body = data.trim_end_matches('=');
        return matches!(kind, "png" | "jpeg" | "gif" | "webp")
            && !body.is_empty()
            && data.len() - body.len() <= 2
            && body.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'+' || b == b'/');
    }
    let remote = url
        .strip_prefix("http://")
        .or_else(|| url.strip_prefix("https://"))
        .is_some_and(|rest| {
            rest.chars()
                .next()
                .is_some_and(|c| !matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}'))
        });
    let rooted = url.starts_with('/') && !url.starts_with("//");
    // Printable ASCII without space or backslash, plus anything above ASCII.
    (remote || rooted) && url.chars().all(|c| c != '\\' && (('!'..='~').contains(&c) || c >= '\u{80}'))
}

impl Prop {
    pub fn default_value(&self) -> Value {
        match self.kind {
            Kind::String | Kind::Enum | Kind::Currency | Kind::ImageUrl => {
                Value::Text(self.default.as_str().expect("default").into())
            }
            Kind::Boolean => Value::Bool(self.default.as_bool().expect("default")),
            Kind::Number | Kind::Integer | Kind::PositiveNumber => Value::Number(self.default.as_f64().expect("default")),
            Kind::OptionalNumber => Value::OptionalNumber(self.default.as_f64()),
            Kind::Cell => Value::Cell(match &self.default {
                serde_json::Value::Bool(flag) => Cell::Bool(*flag),
                serde_json::Value::Number(number) => Cell::Number(number.as_f64().expect("default")),
                serde_json::Value::String(text) => Cell::Text(text.as_str().into()),
                _ => Cell::Null,
            }),
            Kind::Strings => Value::Strings(None),
            Kind::Rows => Value::Rows(None),
            Kind::Options => Value::Options(None),
        }
    }

    fn max_entries(&self) -> usize {
        // A float cast saturates, so no `max` of its own leaves the shared one.
        schema().limits.items.min(self.max as usize)
    }

    pub fn appendable(&self) -> bool {
        matches!(self.kind, Kind::String | Kind::Strings | Kind::Rows | Kind::Options)
    }

    /// The value to store for `raw` off the wire, or `None` if it is unusable.
    pub fn read(&self, raw: &Json, note: &mut Notes) -> Option<Value> {
        let in_range = |raw| finite(raw).filter(|n| *n >= self.min && *n <= self.max);
        match self.kind {
            Kind::String => raw.as_str().map(|text| Value::Text(clip(text, note))),
            Kind::Enum => raw
                .as_str()
                .filter(|text| self.values.iter().any(|v| v == text))
                .map(|text| Value::Text(text.into())),
            Kind::Boolean => match raw {
                Json::Bool(flag) => Some(Value::Bool(*flag)),
                _ => None,
            },
            Kind::Number => in_range(raw).map(Value::Number),
            Kind::Integer => in_range(raw).filter(|n| n.fract() == 0.0).map(Value::Number),
            Kind::PositiveNumber => in_range(raw).filter(|n| *n > 0.0).map(Value::Number),
            Kind::OptionalNumber => in_range(raw).map(|n| Value::OptionalNumber(Some(n))),
            Kind::Currency => raw
                .as_str()
                .filter(|text| is_currency(text))
                .map(|text| Value::Text(text.into())),
            Kind::ImageUrl => raw
                .as_str()
                .filter(|url| is_safe_image_url(url) && !exceeds(url, schema().limits.string))
                .map(|url| Value::Text(url.into())),
            Kind::Cell => read_cell(raw, note).map(Value::Cell),
            Kind::Strings => read_array(&None, raw, note, read_string_entry, keep_all, self.max_entries()).map(Value::Strings),
            Kind::Rows => read_array(&None, raw, note, read_row, keep_all, self.max_entries()).map(Value::Rows),
            Kind::Options => read_array(&None, raw, note, read_choice, unique_choices, self.max_entries()).map(Value::Options),
        }
    }

    /// `current` grown by `raw`, or `None` if that cannot be done.
    pub fn append(&self, current: &Value, raw: &Json, note: &mut Notes) -> Option<Value> {
        match current {
            Value::Text(text) if self.kind == Kind::String => {
                raw.as_str().map(|more| Value::Text(clip(&format!("{text}{more}"), note)))
            }
            Value::Strings(entries) => {
                read_array(entries, raw, note, read_string_entry, keep_all, self.max_entries()).map(Value::Strings)
            }
            Value::Rows(entries) => read_array(entries, raw, note, read_row, keep_all, self.max_entries()).map(Value::Rows),
            Value::Options(entries) => {
                read_array(entries, raw, note, read_choice, unique_choices, self.max_entries()).map(Value::Options)
            }
            _ => None,
        }
    }
}
