//@ compile-fail: inside `&mut Holder<F>`, which holds it as its caller does where `call` calls it
// A `&mut` to a closure given to generic code in a field of a generic
// struct it takes by `&mut` and calls, an impl's `&mut self` method, is
// refused (#2724): its caller holds the struct after, which holds the
// closure in its field's box, so it can't be given the closure read
// through.

struct Holder<F> {
    f: F,
    n: u32,
}

impl<F: FnMut(u32) -> u32> Holder<F> {
    fn call(&mut self) -> u32 {
        (self.f)(self.n)
    }
}

fn main() {
    let mut c = |x: u32| x + 1;
    let mut h = Holder { f: &mut c, n: 3 };
    println!("{}", h.call());
    println!("{}", (h.f)(4));
}
