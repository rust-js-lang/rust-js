//@ native: wasm32
// What a struct's `RefCell` field of a number lends is inside the struct,
// past the cell's borrow flag, where rustc's layout puts it: through a
// guard of a field no borrow of which can meet another, which JS holds as a
// handle on the property, in a local, a tuple struct's field, a field of a
// field and an array's item, shared and `&mut`, and through a `Cell` field's
// `get_mut` (#2632). Each pointer was a handle on the handle's own `value`,
// refused as it ran, where wasm32 gives `4`, `8`, `12` and `20`. Run
// natively on wasm32, whose `usize` is rust-js's.
use std::cell::{Cell, RefCell};

struct Counter {
    tag: u8,
    count: RefCell<u32>,
}

struct Wrapped<T>(T);

struct Outer {
    lead: u32,
    inner: Counter,
}

struct Seen {
    tag: u8,
    seen: Cell<u16>,
}

fn main() {
    let plain = Counter {
        tag: 1,
        count: RefCell::new(2),
    };
    let base = &raw const plain as usize;
    let lent = {
        let count = plain.count.borrow();
        &*count as *const u32 as usize - base
    };
    println!("in a local {lent} {}", plain.tag);

    let held = Wrapped(Counter {
        tag: 3,
        count: RefCell::new(4),
    });
    let base = &raw const held.0 as usize;
    let lent = {
        let count = held.0.count.borrow();
        &*count as *const u32 as usize - base
    };
    println!("in a field {lent} {}", held.0.tag);

    let mut outer = Outer {
        lead: 5,
        inner: Counter {
            tag: 6,
            count: RefCell::new(7),
        },
    };
    let base = &raw const outer as usize;
    let lent = {
        let count = outer.inner.count.borrow();
        &*count as *const u32 as usize - base
    };
    println!("in a field of a field {lent} {} {}", outer.lead, outer.inner.tag);
    let written = {
        let mut count = outer.inner.count.borrow_mut();
        *count += 1;
        &raw mut *count as usize - base
    };
    println!("written {written} {}", outer.inner.count.get_mut());

    let counters = [
        Counter {
            tag: 8,
            count: RefCell::new(9),
        },
        Counter {
            tag: 10,
            count: RefCell::new(11),
        },
    ];
    let base = &raw const counters as usize;
    let lent = {
        let count = counters[1].count.borrow();
        &*count as *const u32 as usize - base
    };
    println!("in an array {lent} {}", counters[0].tag + counters[1].tag);

    let mut seen = Seen {
        tag: 12,
        seen: Cell::new(13),
    };
    let base = &raw const seen as usize;
    let at = &raw mut *seen.seen.get_mut() as usize - base;
    println!("a cell's {at} {} {}", seen.tag, seen.seen.get());
}
