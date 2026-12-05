//@ compile-fail: a bound or an associated item of which names `T`
// A `&mut` to a `&mut Box<dyn FnMut>` given to generic code as a `&mut dyn
// Lend<F>` whose trait has a supertrait of `F` too is refused (#2706): the
// supertrait's entries, which give back a `&mut F` of their own, aren't
// read through.

trait Peek<T: ?Sized> {
    fn peek(&mut self) -> &mut T;
}

trait Lend<T: ?Sized>: Peek<T> {
    fn lend(&mut self) -> &mut T;
}

impl<T: ?Sized> Peek<T> for T {
    fn peek(&mut self) -> &mut T {
        self
    }
}

impl<T: ?Sized> Lend<T> for T {
    fn lend(&mut self) -> &mut T {
        self
    }
}

fn call<F: FnMut(u32) -> u32>(f: &mut dyn Lend<F>) -> u32 {
    f.peek()(1) + f.lend()(2)
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    let mut lent = &mut boxed;
    println!("{}", call(&mut lent));
}
