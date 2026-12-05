//@ compile-fail: which `call` calls and gives back or takes in another parameter, or bounds by another trait
// A `&mut` to a `&mut Box<dyn FnMut>` given for generic code's `f: &mut F`
// whose `F` has a bound besides its function trait is refused (#2720):
// generic code calls `f`, so it must be the function, and the other bound's
// impl, made for the `&mut Box`, writes through the cell it's given, which
// the function would lose: `rearm`'s new box was never `boxed`'s.

trait Rearm {
    fn rearm(&mut self);
}

impl Rearm for &mut Box<dyn FnMut(u32) -> u32> {
    fn rearm(&mut self) {
        **self = Box::new(|x| x + 100);
    }
}

fn call<F: FnMut(u32) -> u32 + Rearm>(f: &mut F) -> u32 {
    let first = f(1);
    f.rearm();
    first + f(1)
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    let mut lent = &mut boxed;
    println!("{}", call(&mut lent));
    println!("{}", boxed(2));
}
