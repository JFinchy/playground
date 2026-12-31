//! The port checklist: every recording and scenario of `@techstore/stream-ui` must come out as
//! the TypeScript implementation recorded it in `fixtures/expected`.

use serde_json::{json, Value};
use std::{cell::RefCell, fs, path::PathBuf, rc::Rc};
use stream_ui_leptos::{ControlValue, EndStatus, StreamUi};

fn fixture(path: &str) -> Value {
    let file = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../stream-ui/fixtures")
        .join(path);
    let text = fs::read_to_string(&file).unwrap_or_else(|error| panic!("{}: {error}", file.display()));
    serde_json::from_str(&text).unwrap()
}

/** What `fixtures/expected` holds: diagnostics as `[line, code]`, sorted as the README asks. */
fn view(ui: &StreamUi) -> Value {
    let mut snapshot = ui.snapshot().to_json();
    let diagnostics: Vec<Value> = snapshot["diagnostics"]
        .as_array()
        .unwrap()
        .iter()
        .map(|d| json!([d["line"], d["code"]]))
        .collect();
    let object = snapshot.as_object_mut().unwrap();
    object.remove("revision");
    object.insert("diagnostics".into(), sorted(diagnostics));
    snapshot
}

fn sorted(mut pairs: Vec<Value>) -> Value {
    pairs.sort_by_key(|pair| (pair[0].as_u64(), pair[1].as_str().map(String::from)));
    Value::Array(pairs)
}

fn normalised(mut expected: Value) -> Value {
    let pairs = expected["diagnostics"].as_array().unwrap().clone();
    expected["diagnostics"] = sorted(pairs);
    expected
}

#[test]
fn recordings_end_as_expected() {
    for name in ["product-advisor", "sales-dashboard", "messy"] {
        let recording = fixture(&format!("{name}.json"));
        let ui = StreamUi::new();
        for chunk in recording["chunks"].as_array().unwrap() {
            ui.push(chunk["data"].as_str().unwrap());
        }
        ui.end(EndStatus::Done);
        assert_eq!(view(&ui), normalised(fixture(&format!("expected/{name}.json"))), "{name}");
    }
}

#[test]
fn the_large_recording_parses_cleanly() {
    let recording = fixture("stress-catalog.json");
    let ui = StreamUi::new();
    for chunk in recording["chunks"].as_array().unwrap() {
        ui.push(chunk["data"].as_str().unwrap());
    }
    ui.end(EndStatus::Done);
    assert_eq!(ui.snapshot().to_json()["diagnostics"], json!([]));
    fn count(node: &Value) -> usize {
        1 + node["children"].as_array().unwrap().iter().map(count).sum::<usize>()
    }
    assert!(count(&ui.snapshot().to_json()["root"]) > 1000);
}

fn control(value: &Value) -> ControlValue {
    match value {
        Value::String(text) => ControlValue::Text(text.clone()),
        number => ControlValue::Number(number.as_f64().unwrap()),
    }
}

#[test]
fn scenarios_end_as_expected() {
    let scenarios = fixture("scenarios.json");
    let expected = fixture("expected/scenarios.json");
    let scenarios = scenarios["scenarios"].as_array().unwrap();
    assert_eq!(scenarios.len(), expected.as_object().unwrap().len());

    for scenario in scenarios {
        let name = scenario["name"].as_str().unwrap();
        let ui = StreamUi::new();
        let heard = Rc::new(RefCell::new(Vec::new()));
        let sink = heard.clone();
        ui.on_interaction(move |interaction| sink.borrow_mut().push(interaction.to_json()));
        for step in scenario["steps"].as_array().unwrap() {
            if let Some(text) = step["push"].as_str() {
                ui.push(text);
            } else if let Some(status) = step["end"].as_str() {
                ui.end(EndStatus::parse(status).unwrap());
            } else if step["reopen"] == true {
                ui.reopen();
            } else if let Some(call) = step["setValue"].as_array() {
                ui.set_value(call[0].as_str().unwrap(), control(&call[1]));
            } else {
                ui.press(step["press"].as_str().unwrap());
            }
        }
        let mut actual = view(&ui);
        actual
            .as_object_mut()
            .unwrap()
            .insert("interactions".into(), Value::Array(heard.borrow().clone()));
        assert_eq!(actual, normalised(expected[name].clone()), "{name}");
    }
}

#[test]
fn a_table_is_at_most_50_columns_wide() {
    let many: Vec<String> = (0..60).map(|i| format!("c{i}")).collect();
    let ui = StreamUi::new();
    for line in [
        json!({"op": "add", "id": "t", "type": "table", "props": {"columns": many, "rows": [many, []]}}),
        json!({"op": "append", "id": "t", "prop": "columns", "value": many}),
        json!({"op": "append", "id": "t", "prop": "rows", "value": [many]}),
    ] {
        ui.push(&format!("{line}\n"));
    }
    let snapshot = view(&ui);
    let props = &snapshot["root"]["children"][0]["props"];
    assert_eq!(props["columns"], json!(many[..50]));
    let widths: Vec<usize> = props["rows"]
        .as_array()
        .unwrap()
        .iter()
        .map(|row| row.as_array().unwrap().len())
        .collect();
    assert_eq!(widths, [50, 0, 50]);
    assert!(snapshot["diagnostics"].as_array().unwrap().iter().any(|d| d[1] == "limit"));
}
