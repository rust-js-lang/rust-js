//@ compile-fail: inside `&mut Outer<I>`, which holds it as its caller does where `step` steps it
// A `&mut` to an iterator given to generic code in a field of a generic
// struct inside another it takes by `&mut` and steps is refused (#2724):
// its caller holds the struct after, which holds the iterator in its
// field's box, so it can't be given the iterator read through.

struct Stepped<I> {
    it: I,
}

struct Outer<I> {
    s: Stepped<I>,
    n: u32,
}

fn step<I: Iterator<Item = u32>>(o: &mut Outer<I>) -> Option<u32> {
    o.n += 1;
    o.s.it.next()
}

fn main() {
    let mut v = vec![1u32, 2].into_iter();
    let mut o = Outer { s: Stepped { it: &mut v }, n: 0 };
    println!("{:?}", step(&mut o));
    println!("{:?} {}", o.s.it.next(), o.n);
}
