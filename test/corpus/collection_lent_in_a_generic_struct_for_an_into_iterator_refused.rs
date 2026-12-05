//@ compile-fail: inside `Stepped<I>`, which holds it as its caller does where `count_all` steps it
// A `&mut` to a collection given to generic code in a field of a generic
// struct for a type parameter bound by `IntoIterator` is refused (#2724):
// generic code holds that type parameter as the value itself, which the
// box the field holds the `Vec` in, `$cellOf(items)`, isn't, and no read
// through of it is what a `&mut Vec`'s `into_iter()` steps.

struct Stepped<I> {
    it: I,
}

fn count_all<I: IntoIterator>(s: Stepped<I>) -> usize {
    s.it.into_iter().count()
}

fn main() {
    let mut items = vec![1u32, 2, 3, 4];
    println!("{}", count_all(Stepped { it: &mut items }));
    items.push(5);
    println!("{items:?}");
}
