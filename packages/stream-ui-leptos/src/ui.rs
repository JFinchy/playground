//! The store as a host and a renderer hold it: cheap to clone, with subscribers that may call
//! back into it while they are being told.

use crate::store::{Cause, ControlValue, EndStatus, Interaction, Node, Snapshot, Store, Update};
use std::{
    cell::{Cell, RefCell},
    collections::{BTreeMap, VecDeque},
    rc::{Rc, Weak},
};

type Listeners<T> = RefCell<BTreeMap<u64, Rc<dyn Fn(&T)>>>;

struct Shared {
    store: RefCell<Store>,
    listeners: Listeners<Update>,
    hosts: Listeners<Interaction>,
    next: Cell<u64>,
    /// Updates not yet delivered: one committed by a subscriber waits its turn.
    pending: RefCell<VecDeque<Update>>,
    notifying: Cell<bool>,
}

/// One screen. Clones share it.
#[derive(Clone)]
pub struct StreamUi(Rc<Shared>);

enum Kind {
    Updates,
    Interactions,
}

/// What `subscribe` returns. Dropping it does not unsubscribe.
pub struct Subscription {
    shared: Weak<Shared>,
    kind: Kind,
    key: u64,
}

impl Subscription {
    pub fn cancel(self) {
        let Some(shared) = self.shared.upgrade() else { return };
        // The listener is dropped after the borrow, in case dropping it calls back.
        let gone: Option<Box<dyn std::any::Any>> = match self.kind {
            Kind::Updates => shared.listeners.borrow_mut().remove(&self.key).map(|l| Box::new(l) as _),
            Kind::Interactions => shared.hosts.borrow_mut().remove(&self.key).map(|l| Box::new(l) as _),
        };
        drop(gone);
    }
}

/// Tell every listener. A panic cannot be caught in WebAssembly, so unlike in TypeScript a
/// listener must not panic.
fn tell<T>(listeners: &Listeners<T>, message: &T) {
    let current: Vec<_> = listeners.borrow().values().cloned().collect();
    for listener in current {
        listener(message);
    }
}

impl Default for StreamUi {
    fn default() -> Self {
        Self::new()
    }
}

impl StreamUi {
    pub fn new() -> Self {
        StreamUi(Rc::new(Shared {
            store: RefCell::new(Store::new()),
            listeners: Default::default(),
            hosts: Default::default(),
            next: Cell::new(0),
            pending: Default::default(),
            notifying: Cell::new(false),
        }))
    }

    fn publish(&self, (update, changed): (Update, bool)) -> Update {
        if changed {
            self.0.pending.borrow_mut().push_back(update.clone());
            if !self.0.notifying.replace(true) {
                loop {
                    let next = self.0.pending.borrow_mut().pop_front();
                    let Some(next) = next else { break };
                    tell(&self.0.listeners, &next);
                }
                self.0.notifying.set(false);
            }
        }
        update
    }

    /// Feed the next piece of the stream, split anywhere.
    pub fn push(&self, chunk: &str) -> Update {
        let result = self.0.store.borrow_mut().push(chunk);
        self.publish(result)
    }

    /// The stream stopped. Only `Done` applies an unterminated last line.
    pub fn end(&self, how: EndStatus) -> Update {
        let result = self.0.store.borrow_mut().end(how);
        self.publish(result)
    }

    /// Read more into an ended screen, as when a reply revises it.
    pub fn reopen(&self) -> Update {
        let result = self.0.store.borrow_mut().reopen();
        self.publish(result)
    }

    /// Record what the user chose in a slider or select.
    pub fn set_value(&self, id: &str, value: ControlValue) -> Update {
        let (update, changed, interaction) = self.0.store.borrow_mut().set_value(id, value);
        debug_assert_eq!(update.cause, Cause::User);
        let update = self.publish((update, changed));
        if let Some(interaction) = interaction {
            tell(&self.0.hosts, &interaction);
        }
        update
    }

    /// The user pressed a button or a product's button. `None` if there is none to press.
    pub fn press(&self, id: &str) -> Option<Interaction> {
        let interaction = self.0.store.borrow().press(id)?;
        tell(&self.0.hosts, &interaction);
        Some(interaction)
    }

    /// The same `Rc` until something changes.
    pub fn snapshot(&self) -> Rc<Snapshot> {
        self.0.store.borrow().snapshot()
    }

    pub fn get_node(&self, id: &str) -> Option<Rc<Node>> {
        self.0.store.borrow().node(id)
    }

    fn subscription(&self, kind: Kind) -> Subscription {
        let key = self.0.next.get() + 1;
        self.0.next.set(key);
        Subscription {
            shared: Rc::downgrade(&self.0),
            kind,
            key,
        }
    }

    pub fn subscribe(&self, listener: impl Fn(&Update) + 'static) -> Subscription {
        let subscription = self.subscription(Kind::Updates);
        self.0.listeners.borrow_mut().insert(subscription.key, Rc::new(listener));
        subscription
    }

    /// Hear what the user does.
    pub fn on_interaction(&self, listener: impl Fn(&Interaction) + 'static) -> Subscription {
        let subscription = self.subscription(Kind::Interactions);
        self.0.hosts.borrow_mut().insert(subscription.key, Rc::new(listener));
        subscription
    }
}
