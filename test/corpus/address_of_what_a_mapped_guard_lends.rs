//@ native: wasm32
// What a guard `Ref::map` or `RefMut::map` gives lends is inside the cell,
// at the field its closure reborrows, where rustc's layout puts it: of a
// `RefCell` of a struct, which JS holds as the struct, and of a `{ value }`
// one, a tuple's; a field of a field; written through `RefMut::map`'s; and
// through a parameter, where the guard reaches the pointer by a call. JS
// holds a mapped guard of a number apart from its cell, a copy or a box,
// so each address was the guard's own allocation, `68` or `64` where
// wasm32 gives `8` (#2650). Run natively on wasm32, whose `usize` is
// rust-js's.
use std::cell::{Ref, RefCell, RefMut};

#[repr(C)]
struct Inner {
    x: u16,
    y: u32,
}

#[repr(C)]
struct P {
    a: u8,
    b: u32,
    inner: Inner,
}

fn address_of(m: Ref<'_, u32>) -> usize {
    &*m as *const u32 as usize
}

fn cell_at(cell: &RefCell<P>) -> usize {
    cell as *const RefCell<P> as usize
}

fn pair_at(cell: &RefCell<(u8, u32)>) -> usize {
    cell as *const RefCell<(u8, u32)> as usize
}

fn main() {
    let cell = RefCell::new(P {
        a: 1,
        b: 2,
        inner: Inner { x: 3, y: 4 },
    });
    let base = cell_at(&cell);
    let m = Ref::map(cell.borrow(), |p| &p.b);
    println!("a field {} {}", &*m as *const u32 as usize - base, *m);
    drop(m);
    let m = Ref::map(cell.borrow(), |p| &p.inner.y);
    println!("a field of a field {} {}", &*m as *const u32 as usize - base, *m);
    drop(m);
    let m = Ref::map(cell.borrow(), |p| {
        let inner = &p.inner;
        &inner.y
    });
    println!("a field of a field reborrowed {}", &*m as *const u32 as usize - base);
    drop(m);
    {
        let mut m = RefMut::map(cell.borrow_mut(), |p| &mut p.b);
        *m += 10;
        println!("written {} {}", &mut *m as *mut u32 as usize - base, *m);
    }
    println!(
        "through a call {}",
        address_of(Ref::map(cell.borrow(), |p| &p.b)) - base
    );

    let pair = RefCell::new((5u8, 6u32));
    let at = pair_at(&pair);
    let m = Ref::map(pair.borrow(), |p| &p.1);
    println!("a tuple's {} {}", &*m as *const u32 as usize - at, *m);
    drop(m);
    println!("{} {} {}", cell.borrow().a, cell.borrow().inner.x, pair.borrow().0);
}
