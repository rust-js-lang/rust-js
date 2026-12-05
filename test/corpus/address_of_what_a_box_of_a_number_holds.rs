//@ native: wasm32
// What a `Box`, an `Rc` or an `Arc` of a value JS holds as itself, a
// number, a `bool`, a `char`, holds is an allocation of its own, apart
// from the place that holds the box, and it keeps its address as the box
// moves. In JS that value was the slot's own, `[8, 6]`, so a pointer to it
// was the slot's, `true` where native Rust gives `false`, and two clones of
// one `Rc` were two places (#2717).
use std::collections::HashSet;
use std::rc::Rc;
use std::sync::Arc;

#[repr(C)]
#[derive(Debug, Clone, PartialEq)]
struct P {
    a: u32,
    b: u32,
}

struct S {
    n: u8,
    boxed: Box<u32>,
    real: Box<f64>,
}

enum E {
    Boxed(u8, Box<u32>),
    Other,
}

/// Whether `at` is outside the `size` bytes at `holder`.
fn outside(at: usize, holder: usize, size: usize) -> bool {
    at < holder || at >= holder + size
}

/// What `b` holds, by a pointer generic code makes, of any `T`.
fn held_at<T>(b: &Box<T>) -> *const T {
    &**b
}

/// A box moved through a function, into a tuple of its own.
fn moved(b: Box<u32>) -> (u8, Box<u32>) {
    (7, b)
}

fn main() {
    // The issue's rows: a box in a tuple's slot and in an array's.
    let number = (Box::new(8u32), 6u8);
    let inside = &*number.0 as *const u32 as usize;
    let slot = &raw const number.0 as usize;
    println!("tuple {} {}", inside == slot, outside(inside, &raw const number as usize, size_of_val(&number)));
    let mut items = [Box::new(1u32), Box::new(2u32)];
    let inside = &raw mut *items[1] as usize;
    let slot = &raw const items[1] as usize;
    *items[1] += 1;
    println!("array {} {}", inside == slot, *items[1]);

    // Each width, a float, a `bool` and a `char`.
    let small = (Box::new(1u8), Box::new(2i16), Box::new(3i64), Box::new(4u64), 9u8);
    let holder = &raw const small as usize;
    let size = size_of_val(&small);
    println!(
        "widths {} {} {} {}",
        outside(&raw const *small.0 as usize, holder, size),
        outside(&raw const *small.1 as usize, holder, size),
        outside(&raw const *small.2 as usize, holder, size),
        outside(&raw const *small.3 as usize, holder, size),
    );
    let other = (Box::new(1.5f32), Box::new(2.5f64), Box::new(true), Box::new('x'), Box::new(5usize));
    let holder = &raw const other as usize;
    let size = size_of_val(&other);
    println!(
        "others {} {} {} {} {}",
        outside(&raw const *other.0 as usize, holder, size),
        outside(&raw const *other.1 as usize, holder, size),
        outside(&raw const *other.2 as usize, holder, size),
        outside(&raw const *other.3 as usize, holder, size),
        outside(&raw const *other.4 as usize, holder, size),
    );

    // A struct's field, a variant's field and nested tuples.
    let s = S { n: 1, boxed: Box::new(2), real: Box::new(0.5) };
    let holder = &raw const s as usize;
    println!(
        "field {} {}",
        outside(&raw const *s.boxed as usize, holder, size_of_val(&s)),
        outside(&raw const *s.real as usize, holder, size_of_val(&s)),
    );
    let e = E::Boxed(3, Box::new(4));
    if let E::Boxed(_, b) = &e {
        println!("variant {}", outside(&raw const **b as usize, &raw const e as usize, size_of_val(&e)));
    }
    let nested = ((Box::new(5u32), 6u8), 7u8);
    println!(
        "nested {}",
        outside(&raw const *nested.0.0 as usize, &raw const nested as usize, size_of_val(&nested)),
    );

    // A `Vec` of boxes that grows: what each box holds stays where it is.
    let mut grown = vec![Box::new(10u32)];
    let first = &raw const *grown[0] as usize;
    for i in 0..20 {
        grown.push(Box::new(i));
    }
    println!("grown {} {}", first == &raw const *grown[0] as usize, outside(first, grown.as_ptr() as usize, 21 * 4));

    // Written through `&mut` and raw pointers, read through the box.
    let mut written = (Box::new(10u32), 1u8);
    let p = &mut *written.0 as *mut u32;
    unsafe { *p += 5 };
    let q = &raw mut *written.0;
    unsafe { *q += 1 };
    println!("written {} {}", *written.0, p == q);

    // Moved through a function, and into a `Vec`: its address goes with it.
    let before = (Box::new(11u32), 2u8);
    let p = &raw const *before.0;
    let after = moved(before.0);
    println!("moved {} {}", p == &raw const *after.1, *after.1 + after.0 as u32);
    let mut held = Vec::new();
    held.push(after.1);
    println!("into a vec {}", p == &raw const *held[0]);

    // Two clones of one `Rc`, and of one `Arc`, share one place.
    let shared = Rc::new(12u32);
    let pair = (shared.clone(), shared);
    let holder = &raw const pair as usize;
    let a = &raw const *pair.0 as usize;
    println!("rc {} {}", a == &raw const *pair.1 as usize, outside(a, holder, size_of_val(&pair)));
    let atomic = Arc::new(13u32);
    let pair = (atomic.clone(), 1u8, atomic);
    let a = &raw const *pair.0 as usize;
    println!(
        "arc {} {}",
        a == &raw const *pair.2 as usize,
        outside(a, &raw const pair as usize, size_of_val(&pair)),
    );
    println!("rc as_ptr {}", Rc::as_ptr(&Rc::new(1u8)) as usize != 0);

    // A clone of a box is a box of its own.
    let original = (Box::new(14u32), 3u8);
    let copy = (original.0.clone(), 4u8);
    println!(
        "clone {} {}",
        &raw const *copy.0 == &raw const *original.0,
        *copy.0 == *original.0,
    );

    // A box's own place and what it holds, the box alone.
    let alone = Box::new(15u32);
    println!("alone {}", &raw const alone as usize == &raw const *alone as usize);

    // `into_raw` and `from_raw`: the same place, given back.
    let made = (Box::new(16u32), 4u8);
    let at = &raw const *made.0;
    let raw = Box::into_raw(made.0);
    unsafe { *raw += 1 };
    let back = (unsafe { Box::from_raw(raw) }, 5u8);
    println!("raw {} {} {}", at == raw, &raw const *back.0 == raw, *back.0);

    // `==`, `<`, a hash and `{:?}` of boxes are of what they hold.
    let x = (Box::new(17u32), Box::new(17u32), Box::new(18u32));
    let mut seen = HashSet::new();
    seen.insert(x.0.clone());
    println!(
        "values {} {} {} {:?} {} {}",
        x.0 == x.1,
        x.1 < x.2,
        seen.contains(&x.1),
        x.2,
        x.2,
        &raw const *x.0 == &raw const *x.1,
    );

    // Generic code's pointer to what a box holds, of a number and of an
    // object.
    let generic = (Box::new(19u32), 5u8);
    let p = held_at(&generic.0);
    println!(
        "generic number {} {}",
        p == &raw const *generic.0,
        outside(p as usize, &raw const generic as usize, size_of_val(&generic)),
    );
    let object = (Box::new(P { a: 20, b: 21 }), 6u8);
    let p = held_at(&object.0);
    println!("generic object {} {}", p == &raw const *object.0, unsafe { (*p).b });

    println!(
        "{} {} {} {} {} {} {} {} {} {} {} {} {}",
        *number.0 + number.1 as u32,
        *small.0 as i64 + *small.1 as i64 + *small.2 + *small.3 as i64 + small.4 as i64,
        *other.0 as f64 + *other.1,
        *other.2,
        *other.3,
        *other.4,
        s.n as u32 + *s.boxed,
        *s.real,
        *nested.0.0 + nested.0.1 as u32 + nested.1 as u32,
        grown.len(),
        *pair.0 + *pair.2,
        *x.2 + *generic.0 + generic.1 as u32,
        object.0.a + object.1 as u32,
    );
    if let E::Boxed(n, b) = e {
        println!("{} {}", n, *b);
    }
    let _ = E::Other;
}
