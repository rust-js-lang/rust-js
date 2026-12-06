//@ compile-fail: assigning a whole value through a `&mut`
// A closure written whole through a `&mut` a struct's field holds, the
// struct itself another's field, `*o.inner.f = make(100)`: refused, as a
// `&mut` to a function is the function (ADR 0099). Before, it wrote the
// field's cell, `o.inner.f.value`, and `c` kept the old function (#2740).

struct Inner<'a, F> {
    f: &'a mut F,
}

struct Outer<'a, F> {
    inner: Inner<'a, F>,
}

fn make(k: u32) -> impl FnMut(u32) -> u32 {
    move |x| x + k
}

fn main() {
    let mut c = make(1);
    let o = Outer {
        inner: Inner { f: &mut c },
    };
    *o.inner.f = make(100);
    println!("{}", c(0));
}
