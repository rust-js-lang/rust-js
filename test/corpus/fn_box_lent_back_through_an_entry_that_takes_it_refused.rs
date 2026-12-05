//@ compile-fail: whose `put` takes or gives a `T` otherwise than giving back a `&mut T`
// A `&mut` to a `&mut Box<dyn FnMut>` given to generic code as a `&mut dyn
// Slot<F>` whose trait has an entry that takes an `F` too is refused
// (#2706): generic code calls the `&mut F` the trait gives back, so it must
// be the function, and the entry that takes an `F` could write one whole
// through it, which read through would lose.

trait Slot<T> {
    fn slot(&mut self) -> &mut T;
    fn put(&mut self, t: T);
}

impl<T> Slot<T> for T {
    fn slot(&mut self) -> &mut T {
        self
    }

    fn put(&mut self, t: T) {
        *self = t;
    }
}

fn call<F: FnMut(u32) -> u32>(f: &mut dyn Slot<F>) -> u32 {
    f.slot()(1)
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    let mut lent = &mut boxed;
    println!("{}", call(&mut lent));
}
