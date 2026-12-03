//@ native: wasm32
// An array's or a `Vec`'s item stays where it is in its container when
// generic code borrows the container again, a walk over its items or a
// reference to one: generic code doesn't know the items' size, and its
// record of where each is, with no size, took the place of the caller's,
// so a pointer into an item the caller made was in the item's own
// allocation: what a `RefCell` field's guard lends, `68` where wasm32 gives
// `16`, `100` in a `Vec`, and a field through a reference, `64` where it
// gives `8` (#2677). Run natively on wasm32, whose `usize` is rust-js's.
use std::cell::RefCell;

struct Counter {
    tag: u8,
    count: RefCell<u32>,
}

struct Pair {
    tag: u8,
    n: u32,
}

fn walk<T, const N: usize>(xs: &[T; N]) -> usize {
    xs.iter().count()
}

fn second<T, const N: usize>(xs: &[T; N]) -> &T {
    &xs[1]
}

struct Shelf<T> {
    items: Vec<T>,
}

impl<T> Shelf<T> {
    fn walk(&self) -> usize {
        self.items.iter().count()
    }
}

fn main() {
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
    let count = counters[1].count.borrow();
    let walked = walk(&counters);
    let lent = &*count as *const u32 as usize - base;
    println!("walked {walked}, lent {lent} {}", counters[0].tag + counters[1].tag);
    let tag = second(&counters).tag;
    let lent = &*count as *const u32 as usize - base;
    println!("an item, lent {lent} {tag}");
    drop(count);

    let pairs = [Pair { tag: 1, n: 2 }, Pair { tag: 3, n: 4 }];
    let base = &raw const pairs as usize;
    let item = &pairs[1];
    let walked = walk(&pairs);
    let n = &raw const item.n as usize - base;
    println!("walked {walked}, a field {n} {}", pairs[0].tag + item.tag);

    let shelf = Shelf {
        items: vec![
            Counter {
                tag: 12,
                count: RefCell::new(13),
            },
            Counter {
                tag: 14,
                count: RefCell::new(15),
            },
        ],
    };
    let base = shelf.items.as_ptr() as usize;
    let count = shelf.items[1].count.borrow();
    let walked = shelf.walk();
    let lent = &*count as *const u32 as usize - base;
    println!("walked {walked}, in a vec {lent} {} {}", shelf.items[0].tag, *count);
}
