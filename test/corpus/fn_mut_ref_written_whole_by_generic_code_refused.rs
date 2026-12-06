//@ compile-fail: read as a value, given to generic code's `&mut T` with another of its type
// A `&mut` to a function read as a value, generic code's own `f: &mut F`,
// given where generic code has a box of its unbound type parameter with
// another of its type, `set(f, g)`, which may write it whole, is refused:
// the `&mut` is the function itself (ADR 0099), with no place a box of it
// could be written back to. Before, the box was an in-place cell of the
// function, `$cellOf(f)`, whose write changed nothing, so the caller's
// closure was the old one: `1` where Rust prints `100` (#2743).

fn set<T>(r: &mut T, v: T) {
    *r = v;
}

fn outer<F: FnMut(u32) -> u32>(f: &mut F, g: F) {
    set(f, g);
}

fn make(k: u32) -> impl FnMut(u32) -> u32 {
    move |x| x + k
}

fn main() {
    let mut c = make(1);
    outer(&mut c, make(100));
    println!("{}", c(0));
}
