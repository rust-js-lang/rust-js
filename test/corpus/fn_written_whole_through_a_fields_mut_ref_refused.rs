//@ compile-fail: assigning a whole value through a `&mut`
// A `fn` pointer written whole through a struct's field of a `&mut` to it,
// `*h.f = hundred`, is refused: a `&mut` to a function is the function
// (ADR 0099), so the field held `p`'s function itself, and the write gave
// the field another, `h.f = hundred`, and `p` kept `one` (#2740).

struct Holder<'a> {
    f: &'a mut fn(u32) -> u32,
}

fn one(x: u32) -> u32 {
    x + 1
}

fn hundred(x: u32) -> u32 {
    x + 100
}

fn main() {
    let mut p: fn(u32) -> u32 = one;
    let h = Holder { f: &mut p };
    *h.f = hundred;
    println!("{}", p(0));
}
