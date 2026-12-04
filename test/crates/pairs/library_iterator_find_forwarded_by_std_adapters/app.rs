//! A consumer's `rev()`, `fuse()` and `chain()` of a library's iterator
//! that writes its own `find` and `rfind`, and of one that writes `find`,
//! run them as std's `Rev`, `Fuse` and `Chain` forward them, called here,
//! held, or by generic code given the adapter, in both builds (#2653).
fn first_over_one<I: Iterator<Item = u32>>(mut it: I) -> Option<u32> {
    it.find(|x| *x > 1)
}

fn last_over_one<I: DoubleEndedIterator<Item = u32>>(mut it: I) -> Option<u32> {
    it.rfind(|x| *x > 1)
}

fn reversed<I: DoubleEndedIterator<Item = u32>>(it: I) -> Option<u32> {
    it.rev().find(|x| *x > 1)
}

pub fn main() {
    println!("{:?}", dep::C(0).rev().find(|x| *x > 1));
    println!("{:?}", dep::C(0).rev().rfind(|x| *x > 1));
    println!("{:?}", first_over_one(dep::C(0).rev()));
    println!("{:?}", reversed(dep::C(0)));
    println!("{:?}", reversed(0..4));
    println!("{:?}", last_over_one(dep::C(0)));
    println!("{:?}", first_over_one(dep::C(0)));
    let mut held = dep::C(1).rev();
    println!("{:?}", held.find(|x| *x > 1));
    println!("{:?}", held.next());
    println!("{:?}", dep::F(0).fuse().find(|x| *x > 1));
    println!("{:?}", first_over_one(dep::F(0).fuse()));
    let mut fused = dep::F(0).fuse();
    println!("{:?}", fused.find(|x| *x > 1));
    println!("{:?}", fused.next());
    println!("{:?}", dep::C(0).fuse().rfind(|x| *x > 1));
    println!("{:?}", last_over_one(dep::C(0).fuse()));
    let mut fused_back = dep::C(1).fuse();
    println!("{:?}", fused_back.rfind(|x| *x > 1));
    println!("{:?}", fused_back.next_back());
    println!("{:?}", dep::C(0).chain(dep::C(0)).find(|x| *x > 1));
    println!("{:?}", dep::C(0).chain(dep::C(0)).rfind(|x| *x > 1));
    println!("{:?}", (0..1).chain(dep::C(0)).find(|x| *x > 1));
    println!("{:?}", (0..4).chain(dep::C(0)).rfind(|x| *x > 1));
    println!("{:?}", first_over_one(dep::C(0).chain(dep::C(0))));
    println!("{:?}", last_over_one(dep::C(0).chain(dep::C(0))));
    println!("{:?}", first_over_one(dep::F(0).chain(dep::F(0))));
    let mut chained = dep::C(0).chain(dep::C(5));
    println!("{:?}", chained.find(|x| *x > 1));
    println!("{:?}", chained.next());
}
