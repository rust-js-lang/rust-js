//@ compile-fail: inside `Stepped<I>`, which `skip_one` steps and gives back
// A `&mut` to an iterator given to generic code in a field of a generic
// struct it steps and gives back is refused (#2724): what it gives back
// would hold the iterator read through where its caller holds the field's
// box.

struct Stepped<I> {
    it: I,
}

fn skip_one<I: Iterator<Item = u32>>(mut s: Stepped<I>) -> Stepped<I> {
    s.it.next();
    s
}

fn main() {
    let mut v = vec![1u32, 2, 3].into_iter();
    let s = skip_one(Stepped { it: &mut v });
    println!("{:?}", s.it.next());
}
