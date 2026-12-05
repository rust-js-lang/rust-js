//@ compile-fail: inside `Stepped<I>`, which `total` steps and gives back or takes in another parameter, or bounds by another trait
// A `&mut` to an iterator given to generic code in a field of a generic
// struct for a type parameter bound by `IntoIterator`, not `Iterator`, is
// refused (#2724): it's read through only where it's bound by `Iterator`
// alone.

struct Stepped<I> {
    it: I,
}

fn total<I: IntoIterator<Item = u32>>(s: Stepped<I>) -> u32 {
    s.it.into_iter().sum()
}

fn main() {
    let mut v = vec![1u32, 2, 3].into_iter();
    println!("{}", total(Stepped { it: &mut v }));
    println!("{:?}", v.next());
}
