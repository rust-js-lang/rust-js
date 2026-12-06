//@ compile-fail: assigning a whole value through a `&mut`
// A closure written whole through a struct's field that holds a `&mut` to
// it, `*h.f = make(100)`, is refused, as `*r = make(100)` of a variable `r`
// is: a `&mut` to a function is the function (ADR 0099), which has no place
// JS could write. Before, the field, generic code's box, held the
// closure's in-place cell, `$cellOf(c1)` (#1405), whose write changed
// nothing, and `c1` kept the old function: `1` where Rust prints `100`
// (#2740).

struct Holder<'a, F> {
    f: &'a mut F,
}

fn make(k: u32) -> impl FnMut(u32) -> u32 {
    move |x| x + k
}

fn main() {
    let mut c1 = make(1);
    let h = Holder { f: &mut c1 };
    *h.f = make(100);
    println!("{}", c1(0));
}
