//@ compile-fail: inside `&mut std::vec::Vec<Stepped<I>>`, which holds it as its caller does where `count_last` steps it
// A `&mut` to a collection given to generic code in a field of a generic
// struct for a type parameter bound by `IntoIterator`, inside a `Vec` it
// takes by `&mut`, is refused (#2724): generic code holds that type
// parameter as the value itself, which the box the field holds the `Vec`
// in isn't.

struct Stepped<I> {
    it: I,
}

fn count_last<I: IntoIterator>(s: &mut Vec<Stepped<I>>) -> usize {
    s.pop().map_or(0, |s| s.it.into_iter().count())
}

fn main() {
    let mut items = vec![1u32, 2, 3, 4];
    let mut all = vec![Stepped { it: &mut items }];
    println!("{}", count_last(&mut all));
    items.push(5);
    println!("{items:?}");
}
