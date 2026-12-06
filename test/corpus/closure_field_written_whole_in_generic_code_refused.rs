//@ compile-fail: assigning a whole value through a `&mut`
// Generic code's write of a function-bound `F` whole through a struct's
// field of a `&mut F`, `*h.f = g`: refused, as `*f = g` of an `f: &mut F`
// is, a `&mut F` of a function-bound `F` being the function (ADR 0099).
// Before, it wrote the field's box, `h.f.value = g`, its caller's
// `$cellOf(c)`, and `c` kept the old function (#2740).

struct Holder<'a, F> {
    f: &'a mut F,
}

fn set<F: FnMut(u32) -> u32>(h: Holder<'_, F>, g: F) {
    *h.f = g;
}

fn make(k: u32) -> impl FnMut(u32) -> u32 {
    move |x| x + k
}

fn main() {
    let mut c = make(1);
    set(Holder { f: &mut c }, make(100));
    println!("{}", c(0));
}
