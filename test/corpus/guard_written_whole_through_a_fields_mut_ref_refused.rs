//@ compile-fail: assigning a whole value through a `&mut`
// A `RefCell`'s guard written whole through a struct's field of a `&mut` to
// it, `*h.g = b.borrow_mut()`: refused, as `*r = ..` of a variable `r` is.
// A guard is its cell's object (ADR 0328), which has no place a write of
// the whole could change. Before, it released `a`'s borrow and gave the
// field the other guard, and `g` still guarded `a`: Rust's `*g += 10` adds
// to `b`, and JS's panicked, "already mutably borrowed" (#2740).

use std::cell::{RefCell, RefMut};

struct Holder<'a, 'b> {
    g: &'a mut RefMut<'b, i32>,
}

fn main() {
    let a = RefCell::new(1);
    let b = RefCell::new(2);
    let mut g: RefMut<i32> = a.borrow_mut();
    {
        let h = Holder { g: &mut g };
        *h.g = b.borrow_mut();
    }
    *g += 10;
    drop(g);
    println!("{} {}", a.borrow(), b.borrow());
}
