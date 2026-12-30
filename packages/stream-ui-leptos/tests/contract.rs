//! Behaviour that a comparison of final trees cannot see: node identity, subscriber order,
//! and calls made from inside a subscriber.

use std::{cell::RefCell, rc::Rc};
use stream_ui_leptos::{format_cell, format_price, Cause, Cell, ControlValue, EndStatus, StreamUi};

fn add(id: &str, kind: &str, props: &str, parent: &str) -> String {
    format!("{{\"op\":\"add\",\"id\":\"{id}\",\"type\":\"{kind}\",\"parent\":\"{parent}\",\"props\":{props}}}\n")
}

#[test]
fn unchanged_nodes_keep_their_allocation_and_changes_replace_the_ancestors() {
    let ui = StreamUi::new();
    ui.push(&(add("box", "layout", "{}", "root") + &add("a", "text", "{}", "box") + &add("b", "text", "{}", "box")));
    let node = |id| ui.get_node(id).unwrap();
    let (root, box_, a, b) = (ui.snapshot().root.clone(), node("box"), node("a"), node("b"));

    let update = ui.push("{\"op\":\"set\",\"id\":\"a\",\"props\":{\"text\":\"A\"}}\n");

    assert_eq!(update.updated, ["a"]);
    assert!(!Rc::ptr_eq(&ui.snapshot().root, &root));
    assert!(!Rc::ptr_eq(&node("box"), &box_));
    assert!(!Rc::ptr_eq(&node("a"), &a));
    assert!(Rc::ptr_eq(&node("b"), &b));
}

#[test]
fn the_snapshot_is_the_same_object_until_something_changes() {
    let ui = StreamUi::new();
    ui.push(&add("t", "text", "{\"text\":\"same\"}", "root"));
    let snapshot = ui.snapshot();
    ui.push("{\"op\":\"set\",\"id\":\"t\",\"props\":{\"text\":\"same\"}}\n");
    ui.push("");
    ui.reopen();
    assert!(Rc::ptr_eq(&ui.snapshot(), &snapshot));
}

#[test]
fn every_subscriber_hears_updates_in_order_even_if_one_calls_back() {
    let ui = StreamUi::new();
    let inner = ui.clone();
    ui.subscribe(move |update| {
        if update.added.iter().any(|id| id == "s") {
            inner.set_value("s", ControlValue::Number(9.0));
        }
    });
    let heard = Rc::new(RefCell::new(Vec::new()));
    let sink = heard.clone();
    ui.subscribe(move |update| sink.borrow_mut().push((update.revision, update.cause)));
    ui.push(&add("s", "slider", "{}", "root"));
    assert_eq!(*heard.borrow(), [(1, Cause::Stream), (2, Cause::User)]);
}

#[test]
fn listeners_can_unsubscribe() {
    let ui = StreamUi::new();
    let count = Rc::new(RefCell::new((0, 0)));
    let (updates, actions) = (count.clone(), count.clone());
    let stop_updates = ui.subscribe(move |_| updates.borrow_mut().0 += 1);
    let stop_actions = ui.on_interaction(move |_| actions.borrow_mut().1 += 1);
    ui.push(&add("b", "button", "{}", "root"));
    ui.press("b");
    stop_updates.cancel();
    stop_actions.cancel();
    ui.end(EndStatus::Done);
    ui.press("b");
    assert_eq!(*count.borrow(), (1, 1));
}

#[test]
fn a_value_that_is_not_finite_is_ignored() {
    let ui = StreamUi::new();
    ui.push(&add("s", "slider", "{\"value\":4}", "root"));
    let snapshot = ui.snapshot();
    ui.set_value("s", ControlValue::Number(f64::NAN));
    ui.set_value("s", ControlValue::Number(f64::INFINITY));
    ui.set_value("s", ControlValue::Text("ten".into()));
    assert!(Rc::ptr_eq(&ui.snapshot(), &snapshot));
}

#[test]
fn deeply_nested_values_do_not_overflow_the_stack() {
    let ui = StreamUi::new();
    let depth = 400_000;
    let rows = "[".repeat(depth) + &"]".repeat(depth);
    ui.push(&add("t", "table", &format!("{{\"rows\":{rows}}}"), "root"));
    ui.push(&("[".repeat(900_000) + "\n"));
    assert!(ui.get_node("t").is_some());
}

#[test]
fn cells_and_prices_are_formatted_as_the_contract_says() {
    for (cell, text) in [
        (Cell::Null, ""),
        (Cell::Bool(true), "Yes"),
        (Cell::Bool(false), "No"),
        (Cell::Number(3.0), "3"),
        (Cell::Number(-0.0), "0"),
        (Cell::Number(623.5), "623.5"),
        (Cell::Number(1e21), "1e+21"),
        (Cell::Number(1.5e-7), "1.5e-7"),
        (Cell::Number(0.000001), "0.000001"),
    ] {
        assert_eq!(format_cell(&cell), text);
    }
    assert_eq!(format_price(12.5, "USD"), "$12.50");
    assert_eq!(format_price(12.5, "EUR"), "EUR 12.50");
    // An exact half goes up, as `toFixed` does.
    assert_eq!(format_price(0.125, "USD"), "$0.13");
}
