//@ compile-fail: which `call` takes or gives elsewhere, or bounds by another trait
// A `&mut` to a `&mut Box<dyn FnMut>` given to generic code as a `&mut dyn
// Lend<F>` whose `F` has a bound besides its function trait is refused
// (#2706, as #2720's `&mut F`): the `&mut F` its entry gives back would be
// the function generic code calls, and the other bound's impl, made for the
// `&mut Box`, writes through the cell it's given, which the function would
// lose.

trait Lend<T: ?Sized> {
    fn lend(&mut self) -> &mut T;
}

impl<T: ?Sized> Lend<T> for T {
    fn lend(&mut self) -> &mut T {
        self
    }
}

trait Rearm {
    fn rearm(&mut self);
}

impl Rearm for &mut Box<dyn FnMut(u32) -> u32> {
    fn rearm(&mut self) {
        **self = Box::new(|x| x + 100);
    }
}

fn call<F: FnMut(u32) -> u32 + Rearm>(f: &mut dyn Lend<F>) -> u32 {
    let f = f.lend();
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
