//@ native: wasm32
// A pointer to what a `Box` held in a tuple holds, made of a reference to
// it, `&*owned.0 as *const P`, is the boxed value's, an allocation of its
// own, never the tuple's slot that holds the box (#2716).
use std::cell::RefCell;
use std::rc::Rc;

#[repr(C)]
struct P {
    a: u32,
    b: u32,
}

#[repr(C)]
struct Q(u8, u32);

struct S {
    n: u8,
    boxed: Box<P>,
}

/// Where `field` is in what `start` points to, and whether `start` is
/// outside the `size` bytes at `holder`.
fn report(name: &str, start: usize, field: usize, holder: usize, size: usize) {
    let outside = start < holder || start >= holder + size;
    println!("{name} {} {outside}", field - start);
}

fn main() {
    // The issue's row.
    let owned = (Box::new(P { a: 1, b: 2 }), 6u8);
    let at = &*owned.0 as *const P as usize;
    report("box", at, &owned.0.b as *const u32 as usize, &raw const owned as usize, size_of_val(&owned));
    println!("box raw {}", at == &raw const *owned.0 as usize);

    // Mutably.
    let mut changed = (Box::new(P { a: 1, b: 2 }), 6u8);
    let at = &mut *changed.0 as *mut P as usize;
    changed.0.a += 1;
    report("box mut", at, &changed.0.b as *const u32 as usize, &raw const changed as usize, size_of_val(&changed));

    // A box of a cell.
    let cell = (Box::new(RefCell::new(P { a: 1, b: 2 })), 6u8);
    let at = &*cell.0 as *const RefCell<P> as usize;
    let lent = &*cell.0.borrow() as *const P as usize;
    report("box cell", at, lent, &raw const cell as usize, size_of_val(&cell));

    // A box of a tuple struct, an array in JS.
    let pair = (7u8, Box::new(Q(3, 4)));
    let at = &*pair.1 as *const Q as usize;
    report("box tuple struct", at, &pair.1.1 as *const u32 as usize, &raw const pair as usize, size_of_val(&pair));

    // Nested tuples.
    let nested = ((Box::new(P { a: 1, b: 2 }), 6u8), 9u8);
    let at = &*nested.0.0 as *const P as usize;
    report("nested", at, &nested.0.0.b as *const u32 as usize, &raw const nested as usize, size_of_val(&nested));

    // A struct's field.
    let s = S { n: 5, boxed: Box::new(P { a: 1, b: 2 }) };
    let at = &*s.boxed as *const P as usize;
    report("field", at, &s.boxed.b as *const u32 as usize, &raw const s as usize, size_of_val(&s));

    // An array's item.
    let boxes = [Box::new(P { a: 1, b: 2 }), Box::new(P { a: 3, b: 4 })];
    let at = &*boxes[1] as *const P as usize;
    report("item", at, &boxes[1].b as *const u32 as usize, &raw const boxes as usize, size_of_val(&boxes));

    // An `Option<Box<P>>` in a tuple.
    let maybe = (Some(Box::new(P { a: 1, b: 2 })), 6u8);
    let at = &**maybe.0.as_ref().unwrap() as *const P as usize;
    report("option box", at, &maybe.0.as_ref().unwrap().b as *const u32 as usize, &raw const maybe as usize, size_of_val(&maybe));

    // An `Rc` in a tuple.
    let shared = (Rc::new(P { a: 1, b: 2 }), 6u8);
    let at = &*shared.0 as *const P as usize;
    report("rc", at, &shared.0.b as *const u32 as usize, &raw const shared as usize, size_of_val(&shared));

    // A reference in a tuple.
    let p = P { a: 1, b: 2 };
    let refs = (&p, 7u8);
    let at = &*refs.0 as *const P as usize;
    report("ref", at, &refs.0.b as *const u32 as usize, &raw const refs as usize, size_of_val(&refs));
    println!("ref is p {}", at == &raw const p as usize);

    // A box of a number in a tuple, made of a reference or raw: one place.
    // (Apart from the slot that holds it is #2717.)
    let number = (Box::new(8u32), 6u8);
    let at = &*number.0 as *const u32 as usize;
    println!("box number {}", at == &raw const *number.0 as usize);

    // A reference made in either branch, then the pointer.
    let other = (Box::new(P { a: 3, b: 4 }), 1u8);
    let chosen = if owned.1 > other.1 { &*owned.0 } else { &*other.0 };
    let at = chosen as *const P as usize;
    report("chosen", at, &owned.0.b as *const u32 as usize, &raw const owned as usize, size_of_val(&owned));
    println!("eq {} {}", std::ptr::eq(&*owned.0, chosen), std::ptr::eq(&*other.0, chosen));

    // A box alone, as before.
    let alone = Box::new(P { a: 1, b: 2 });
    let at = &*alone as *const P as usize;
    report("alone", at, &alone.b as *const u32 as usize, &raw const alone as usize, size_of_val(&alone));

    println!(
        "{} {} {} {} {} {} {} {} {} {} {} {} {} {}",
        owned.0.a + owned.1 as u32,
        changed.0.a,
        cell.0.borrow().b,
        pair.1.0 + pair.0,
        nested.0.0.a + nested.1 as u32,
        s.n as u32 + s.boxed.a,
        boxes[0].a,
        maybe.0.unwrap().b,
        shared.0.a,
        refs.1,
        p.b,
        alone.a,
        *number.0,
        other.0.a,
    );
}
