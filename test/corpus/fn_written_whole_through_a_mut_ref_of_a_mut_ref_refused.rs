//@ compile-fail: assigning a whole value through a `&mut`
// A function written whole through generic code's `f: &mut &mut F`, `**f =
// g`, is refused: a `&mut` to a function is the function (ADR 0099), at
// any depth of `&mut` (#2704), whose JS has no place a write could change,
// as `*f = g` of an `f: &mut F` is refused.

fn replace_with<F: FnMut(u32) -> u32>(f: &mut &mut F, g: F) {
    **f = g;
}

fn make(k: u32) -> impl FnMut(u32) -> u32 {
    move |x| x + k
}

fn main() {
    let mut c = make(1);
    replace_with(&mut &mut c, make(100));
    println!("{}", c(0));
}
