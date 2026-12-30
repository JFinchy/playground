//! The Rust side of `test/parity.test.ts`: reads cases as JSON on stdin, makes the calls, and
//! prints everything the store said and holds.

use serde_json::{json, Value};
use std::{cell::RefCell, io, rc::Rc};
use stream_ui_leptos::{format_cell, format_price, Cell, ControlValue, EndStatus, StreamUi};

fn run(case: &Value) -> Value {
    let ui = StreamUi::new();
    let heard = Rc::new(RefCell::new(Vec::new()));
    let sink = heard.clone();
    ui.on_interaction(move |interaction| sink.borrow_mut().push(interaction.to_json()));
    let log: Vec<Value> = case["steps"]
        .as_array()
        .expect("steps")
        .iter()
        .map(|step| {
            if let Some(text) = step["push"].as_str() {
                ui.push(text).to_json()
            } else if let Some(status) = step["end"].as_str() {
                ui.end(EndStatus::parse(status).expect("status")).to_json()
            } else if step["reopen"] == true {
                ui.reopen().to_json()
            } else if let Some(call) = step["setValue"].as_array() {
                let value = match &call[1] {
                    Value::String(text) => ControlValue::Text(text.clone()),
                    number => ControlValue::Number(number.as_f64().expect("number")),
                };
                ui.set_value(call[0].as_str().expect("id"), value).to_json()
            } else {
                let id = step["press"].as_str().expect("a known step");
                ui.press(id).map_or(Value::Null, |interaction| interaction.to_json())
            }
        })
        .collect();
    let heard = heard.borrow().clone();
    json!({ "log": log, "heard": heard, "snapshot": ui.snapshot().to_json() })
}

fn main() {
    let input: Value = serde_json::from_reader(io::stdin().lock()).expect("input");
    let cases: Vec<Value> = input["cases"].as_array().expect("cases").iter().map(run).collect();
    let numbers: Vec<Value> = input["numbers"]
        .as_array()
        .expect("numbers")
        .iter()
        // Sent as text: `str::parse` reads it exactly.
        .map(|text| {
            let n: f64 = text.as_str().expect("text").parse().expect("number");
            json!([format_cell(&Cell::Number(n)), format_price(n, "USD"), format_price(n, "EUR")])
        })
        .collect();
    serde_json::to_writer(io::stdout().lock(), &json!({ "cases": cases, "numbers": numbers })).expect("output");
}
