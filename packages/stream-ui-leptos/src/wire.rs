//! The store's types as the JSON that the TypeScript implementation would print, for hosts that
//! send them on and for comparing the two.

use crate::{
    schema::{Cell, Value as Prop},
    store::{Cause, ControlValue, Interaction, Node, Snapshot, Update},
};
use serde_json::{json, Map, Value};

/// A number with no fraction has no decimal point, as in JavaScript.
fn number(value: f64) -> Value {
    if value.fract() == 0.0 && value.abs() < 9e15 {
        json!(value as i64)
    } else {
        json!(value)
    }
}

fn cell(value: &Cell) -> Value {
    match value {
        Cell::Null => Value::Null,
        Cell::Bool(flag) => json!(flag),
        Cell::Number(n) => number(*n),
        Cell::Text(text) => json!(&**text),
    }
}

fn prop(value: &Prop) -> Value {
    match value {
        Prop::Text(text) => json!(&**text),
        Prop::Bool(flag) => json!(flag),
        Prop::Number(n) => number(*n),
        Prop::OptionalNumber(n) => n.map_or(Value::Null, number),
        Prop::Cell(value) => cell(value),
        Prop::Strings(items) => items.iter().flat_map(|i| i.iter()).map(|s| json!(&**s)).collect(),
        Prop::Rows(rows) => rows
            .iter()
            .flat_map(|r| r.iter())
            .map(|row| row.iter().map(cell).collect::<Value>())
            .collect(),
        Prop::Options(options) => options
            .iter()
            .flat_map(|o| o.iter())
            .map(|o| json!({ "value": &*o.value, "label": &*o.label }))
            .collect(),
    }
}

impl ControlValue {
    pub fn to_json(&self) -> Value {
        match self {
            ControlValue::Number(n) => number(*n),
            ControlValue::Text(text) => json!(text),
        }
    }
}

impl Node {
    pub fn to_json(&self) -> Value {
        let props: Map<String, Value> = self
            .props
            .iter()
            .map(|(name, value)| (name.to_string(), prop(value)))
            .collect();
        let mut node = json!({
            "id": &*self.id,
            "type": self.kind,
            "props": props,
            "children": self.children.iter().map(|child| child.to_json()).collect::<Value>(),
        });
        if let Some(value) = &self.value {
            node["value"] = value.to_json();
        }
        node
    }
}

impl Snapshot {
    pub fn to_json(&self) -> Value {
        json!({
            "revision": self.revision,
            "status": self.status.as_str(),
            "screenId": self.screen_id,
            "root": self.root.to_json(),
            "diagnostics": self.diagnostics.iter()
                .map(|d| json!({ "line": d.line, "code": d.code, "message": d.message }))
                .collect::<Value>(),
        })
    }
}

impl Update {
    pub fn to_json(&self) -> Value {
        json!({
            "revision": self.revision,
            "cause": match self.cause { Cause::Stream => "stream", Cause::User => "user" },
            "added": self.added,
            "updated": self.updated,
            "removed": self.removed,
        })
    }
}

impl Interaction {
    pub fn to_json(&self) -> Value {
        match self {
            Interaction::Change {
                screen_id,
                node_id,
                value,
            } => {
                json!({ "type": "change", "screenId": screen_id, "nodeId": node_id, "value": value.to_json() })
            }
            Interaction::Action {
                screen_id,
                node_id,
                action,
                values,
            } => {
                let values: Map<String, Value> = values.iter().map(|(id, value)| (id.clone(), value.to_json())).collect();
                json!({ "type": "action", "screenId": screen_id, "nodeId": node_id, "action": action, "values": values })
            }
        }
    }
}
