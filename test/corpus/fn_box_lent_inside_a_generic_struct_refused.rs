//@ compile-fail: inside `Holder<F>`, which holds it as its caller does where `run` calls it
// A `&mut` to a boxed function given to generic code in a field of a
// generic struct, `Holder<F>`, that it calls is refused (#2721): the
// struct holds it as its caller does, the place that holds the box.

struct Holder<F> {
    f: F,
    n: u32,
}

fn run<F: FnMut(u32) -> u32>(mut h: Holder<F>) -> u32 {
    (h.f)(h.n)
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    println!("{}", run(Holder { f: &mut boxed, n: 2 }));
}
