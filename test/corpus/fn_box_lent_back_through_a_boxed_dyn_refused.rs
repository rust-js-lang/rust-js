//@ compile-fail: held otherwise than behind a reference
// A `&mut` to a `Box<dyn FnMut>` given to generic code as a `Box<dyn
// Lend<F>>` whose blanket impl gives `self` back as the `&mut F` it calls
// is refused (#2706): only a `dyn` behind a reference, whose pair is given
// on, has its entries read through.

trait Lend<T: ?Sized> {
    fn lend(&mut self) -> &mut T;
}

impl<T: ?Sized> Lend<T> for T {
    fn lend(&mut self) -> &mut T {
        self
    }
}

fn call<F: FnMut(u32) -> u32>(mut f: Box<dyn Lend<F> + '_>) -> u32 {
    let f = (*f).lend();
    f(1) + f(2)
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    println!("{}", call(Box::new(&mut boxed)));
}
