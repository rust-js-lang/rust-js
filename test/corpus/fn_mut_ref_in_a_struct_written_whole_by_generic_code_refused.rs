//@ compile-fail: a `&mut` to a function, `&mut G`, read as a value, given to generic code's `&'a mut F` with another of its type
// Generic code's own `&mut G`, read as a value, the function itself, in a
// struct's field held as generic code's box, given to generic code with
// another `G` it may write it whole with: JS's function has no place to
// keep the write, so it's refused (#2745).

struct Holder<'a, F> {
    f: &'a mut F,
}

fn set_held<F>(h: Holder<'_, F>, g: F) {
    *h.f = g;
}

fn outer<G: FnMut(u32) -> u32>(g: &mut G, other: G) {
    let h = Holder { f: g };
    set_held(h, other);
}

fn make(k: u32) -> impl FnMut(u32) -> u32 {
    move |x| x + k
}

fn main() {
    let mut c = make(1);
    outer(&mut c, make(100));
    println!("{}", c(0));
}
