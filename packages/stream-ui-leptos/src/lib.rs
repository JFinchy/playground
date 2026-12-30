//! Leptos port of `@techstore/stream-ui` and its renderers. The contract is that package's
//! README; this one only says what differs here.
//!
//! Everything but `view` is plain Rust with no browser dependency.

mod format;
mod json;
mod lines;
mod schema;
mod store;
mod ui;
mod view;
mod wire;

pub use format::{format_cell, format_number, format_price, format_status};
pub use lines::{exceeds, Line, LineSplitter};
pub use schema::{schema, Array, Cell, Choice, Component, Kind, Limits, Prop, Row, Schema, Value};
pub use store::{Cause, ControlValue, Diagnostic, EndStatus, Interaction, Node, Props, Snapshot, Status, Update};
pub use ui::{StreamUi, Subscription};
pub use view::{mount_stream_ui, StreamUiView, StreamUiViewProps};
