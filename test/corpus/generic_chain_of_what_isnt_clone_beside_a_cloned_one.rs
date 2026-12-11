// A `pub` generic function's chain of an `I` not bound by `Clone`, stepped
// from its back, beside another's clone of a chain of its own: rustc names
// both `Chain<I, I>`, but nothing clones the first, as its `I` may not be
// `Clone`, so it's made as no clone needs (ADR 0525), where it was refused
// as one its callers may clone (#1119). One returned is its caller's
// instance, which its caller clones; and a map's alike.
use std::iter::{Chain, Map};
use std::ops::Range;

pub fn chained<I: DoubleEndedIterator<Item = i32>>(a: I, b: I) -> Option<i32> {
    a.chain(b).map(|x| x + 1).next_back()
}

pub fn cycled<J: Iterator<Item = i32> + Clone>(a: J, b: J) -> Vec<i32> {
    a.chain(b).cycle().take(5).collect()
}

pub fn made<I: Iterator<Item = i32>>(a: I, b: I) -> Chain<I, I> {
    a.chain(b)
}

pub fn mapped<I: Iterator<Item = i32>, F: FnMut(i32) -> i32>(i: I, f: F) -> Map<I, F> {
    i.map(f)
}

pub fn map_cycled<I: Iterator<Item = i32> + Clone, F: FnMut(i32) -> i32 + Clone>(i: I, f: F) -> Vec<i32> {
    i.map(f).cycle().take(5).collect()
}

fn main() {
    println!("{:?} {:?}", chained(1..3, 4..6), chained(vec![1].into_iter(), vec![].into_iter()));
    println!("{:?} {:?}", cycled(1..3, 4..5), cycled(vec![7].into_iter(), vec![8].into_iter()));

    let c: Chain<Range<i32>, Range<i32>> = made(1..3, 4..5);
    let mut d = c.clone();
    d.next();
    println!("{:?} {:?}", c.collect::<Vec<_>>(), d.collect::<Vec<_>>());
    let e = made(vec![1, 2].into_iter(), vec![3].into_iter());
    let f = e.clone();
    println!("{:?} {:?}", e.cycle().take(4).collect::<Vec<_>>(), f.count());

    let m = mapped(1..4, |x| x * 10);
    let mut n = m.clone();
    n.next();
    println!("{:?} {:?}", m.collect::<Vec<_>>(), n.collect::<Vec<_>>());
    let v = mapped(vec![1, 2].into_iter(), |x| x + 1);
    println!("{:?}", v.cycle().take(5).collect::<Vec<_>>());
    println!("{:?}", map_cycled(1..3, |x| x - 1));
}
