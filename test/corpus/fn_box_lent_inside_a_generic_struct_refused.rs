//@ compile-fail: inside `&mut Holder<F>`, which holds it as its caller does where `run` calls it
// A `&mut` to a boxed function given to generic code in a field of a
// generic struct, `Holder<F>`, that it takes by `&mut` and calls is refused
// (#2721): its caller holds the struct after, the place that holds the
// box. One given by value is read through (#2724).

struct Holder<F> {
    f: F,
    n: u32,
}

fn run<F: FnMut(u32) -> u32>(h: &mut Holder<F>) -> u32 {
    (h.f)(h.n)
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    let mut h = Holder { f: &mut boxed, n: 2 };
    println!("{}", run(&mut h));
    *h.f = Box::new(|x| x + 1);
    println!("{}", boxed(1));
}
