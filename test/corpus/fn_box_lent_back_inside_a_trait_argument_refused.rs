//@ compile-fail: inside `std::option::Option<F>`
// A `&mut` to a `&mut Box<dyn FnMut>` given to generic code inside an
// argument of a `dyn`'s trait, `&mut dyn Lend<Option<F>>`, is refused
// (#2706): what its entry gives back holds it as its caller does, a cell,
// where generic code calls the function.

trait Lend<T> {
    fn lend(&mut self) -> &mut T;
}

impl<T> Lend<T> for T {
    fn lend(&mut self) -> &mut T {
        self
    }
}

fn call<F: FnMut(u32) -> u32>(f: &mut dyn Lend<Option<F>>) -> u32 {
    match f.lend() {
        Some(f) => f(1),
        None => 0,
    }
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    let mut lent = Some(&mut boxed);
    println!("{}", call(&mut lent));
}
