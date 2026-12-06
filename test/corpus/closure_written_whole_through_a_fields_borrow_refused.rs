//@ compile-fail: assigning a whole value through a `&mut`
// A closure written whole through a `&mut` to a struct's field held in a
// variable of its own, `let r = &mut s.f; *r = make(100)`: refused, as the
// variable `r` holds the function, a `&mut` to a function being the
// function (ADR 0099), and a write would give `r` another; MIR makes `r`
// as the field's place, but its JS isn't that place (#2740).

struct S<F> {
    f: F,
}

fn make(k: u32) -> impl FnMut(u32) -> u32 {
    move |x| x + k
}

fn main() {
    let mut s = S { f: make(1) };
    let r = &mut s.f;
    *r = make(100);
    println!("{}", (s.f)(0));
}
