// The crate's generic code declaring `f: &mut &mut F` of a function-bound
// `F`: a `&mut` to a function is the function (ADR 0099), at any depth of
// `&mut`, so it's called as the function it refers to (#2704). Of `FnMut`,
// `Fn` and `FnOnce`'s `&mut` given on; `&mut &mut &mut F`; a `FnMut` with
// state, seen after; a reborrow given on through a chain of helpers; called
// in a closure, inside an `Option` and given back; given a closure, a
// function, a `Box<dyn FnMut>`'s `&mut`, a `&mut dyn FnMut` and generic
// code's own `&mut F`; a `&mut &mut dyn FnMut` too.

fn call_deep<F: FnMut(u32) -> u32>(f: &mut &mut F) -> u32 {
    f(4)
}

fn call_deeper<F: FnMut(u32) -> u32>(f: &mut &mut &mut F) -> u32 {
    f(5) + call_deep(*f)
}

fn call_shared<F: Fn(u32) -> u32>(f: &mut &mut F) -> u32 {
    f(6) * 2
}

fn call_shared_ref<F: Fn(u32) -> u32>(f: &mut &F) -> u32 {
    f(7) + 1
}

// An `FnOnce` can't be called through a `&mut`, but its `&mut` can be given
// on to what calls the `&mut` as an `FnOnce`.
fn once<G: FnOnce(u32) -> u32>(g: G) -> u32 {
    g(8)
}

fn give_once<F: FnMut(u32) -> u32>(f: &mut &mut F) -> u32 {
    once(&mut **f) + once(f)
}

// A reborrow given on through a chain of helpers.
fn outer<F: FnMut(u32) -> u32>(mut f: F) -> u32 {
    middle(&mut f) + f(100)
}

fn middle<F: FnMut(u32) -> u32>(mut f: &mut F) -> u32 {
    let first = call_deep(&mut f);
    let second = inner(&mut f);
    first + second + f(1000)
}

fn inner<F: FnMut(u32) -> u32>(mut f: &mut &mut F) -> u32 {
    call_deeper(&mut f) + f(10)
}

fn call_dyn(f: &mut &mut dyn FnMut(u32) -> u32) -> u32 {
    f(9) + call_deep(&mut &mut *f)
}

fn in_closure<F: FnMut(u32) -> u32>(f: &mut &mut F) -> u32 {
    let mut g = |x: u32| f(x) + 1;
    g(1) + g(2)
}

fn optional<F: FnMut(u32) -> u32>(f: Option<&mut &mut F>) -> u32 {
    match f {
        Some(f) => f(7),
        None => 0,
    }
}

fn give_back<'a, F: FnMut(u32) -> u32>(f: &'a mut &'a mut F) -> &'a mut F {
    f(1);
    &mut **f
}

fn plus_one(x: u32) -> u32 {
    x + 1
}

fn main() {
    // The issue's program.
    let mut closure = |x: u32| x + 1;
    println!("plain: {}", call_deep(&mut &mut closure));
    println!("deeper: {}", call_deeper(&mut &mut &mut closure));

    // State the function keeps, seen after each call.
    let mut seen = Vec::new();
    let mut total = 0;
    let mut counting = |x: u32| {
        seen.push(x);
        total += x;
        total
    };
    println!("counting: {}", call_deep(&mut &mut counting));
    println!("counting deeper: {}", call_deeper(&mut &mut &mut counting));
    println!("counting once: {}", give_once(&mut &mut counting));
    println!("in a closure: {}", in_closure(&mut &mut counting));
    println!("optional: {}", optional(Some(&mut &mut counting)));
    println!("none: {}", optional::<fn(u32) -> u32>(None));
    let mut lent = &mut counting;
    let back = give_back(&mut lent);
    println!("given back: {}", back(3));
    println!("seen: {seen:?}, total: {total}");

    // `Fn` bounds.
    let factor = 3;
    let mut scaled = |x: u32| x * factor;
    println!("shared: {}", call_shared(&mut &mut scaled));
    println!("shared ref: {}", call_shared_ref(&mut &scaled));

    // A function item.
    println!("fn item: {}", call_deep(&mut &mut plus_one));
    let mut pointer: fn(u32) -> u32 = plus_one;
    println!("fn pointer: {}", call_deeper(&mut &mut &mut pointer));

    // A `Box<dyn FnMut>`'s `&mut`, and a `&mut dyn FnMut`.
    let mut calls = 0;
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| {
        calls += 1;
        x * 10 + calls
    });
    println!("boxed: {}", call_deep(&mut &mut boxed));
    let mut lent = &mut boxed;
    println!("boxed lent: {}", call_deep(&mut lent));
    println!("boxed deeper: {}", call_deeper(&mut &mut lent));
    println!("boxed in a closure: {}", in_closure(&mut &mut boxed));
    println!("boxed optional: {}", optional(Some(&mut &mut boxed)));
    let mut relent = &mut boxed;
    println!("boxed lent optional: {}", optional(Some(&mut relent)));
    let mut lent_dyn: &mut dyn FnMut(u32) -> u32 = &mut *boxed;
    println!("dyn: {}", call_deep(&mut &mut lent_dyn));
    println!("dyn deep: {}", call_dyn(&mut lent_dyn));
    drop(boxed);
    println!("boxed calls: {calls}");

    // Through a chain of helpers, each giving on its own reborrow.
    let mut log = Vec::new();
    let chained = outer(|x: u32| {
        log.push(x);
        x + log.len() as u32
    });
    println!("chained: {chained}, log: {log:?}");
}
