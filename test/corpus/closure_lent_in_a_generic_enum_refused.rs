//@ compile-fail: inside `Slot<F>`, which holds it as its caller does where `run` calls it
// A `&mut` to a closure given to generic code in a variant's field of a
// generic enum it calls is refused (#2724): the enum holds it in its
// field's box, which isn't read through.

enum Slot<F> {
    Full(F, u32),
    Empty,
}

fn run<F: FnMut(u32) -> u32>(s: Slot<F>) -> u32 {
    match s {
        Slot::Full(mut f, n) => f(n),
        Slot::Empty => 0,
    }
}

fn main() {
    let mut c = |x: u32| x + 1;
    println!("{}", run(Slot::Full(&mut c, 3)));
    println!("{}", run(Slot::<&mut fn(u32) -> u32>::Empty));
}
