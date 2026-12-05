//@ compile-fail: inside `Holder<F>`, which `run` calls and gives back
// A `&mut` to a closure given to generic code in a field of a generic
// struct it calls and gives back is refused (#2724): what it gives back
// would hold the closure read through where its caller holds the field's
// box.

struct Holder<F> {
    f: F,
    n: u32,
}

fn run<F: FnMut(u32) -> u32>(mut h: Holder<F>) -> Holder<F> {
    h.n = (h.f)(h.n);
    h
}

fn main() {
    let mut c = |x: u32| x + 1;
    let mut h = run(Holder { f: &mut c, n: 3 });
    println!("{}", (h.f)(h.n));
}
