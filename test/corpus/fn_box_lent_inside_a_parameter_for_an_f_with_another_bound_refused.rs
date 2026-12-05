//@ compile-fail: bounds by another trait (#2720)
// A `&mut` to a boxed function given to generic code inside an
// `Option<F>` of an `F` bound by another trait too, which it calls, is
// refused (#2721, #2720): `Rearm`'s impl for the `&mut Box`, made for the
// place, would be given the function, and its write of a new box lost.

trait Rearm {
    fn rearm(&mut self);
}

impl Rearm for &mut Box<dyn FnMut(u32) -> u32> {
    fn rearm(&mut self) {
        **self = Box::new(|x| x + 100);
    }
}

fn call<F: FnMut(u32) -> u32 + Rearm>(f: Option<F>) -> u32 {
    match f {
        Some(mut f) => {
            let before = f(1);
            f.rearm();
            before + f(1)
        }
        None => 0,
    }
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    println!("{}", call(Some(&mut boxed)));
    println!("{}", boxed(2));
}
