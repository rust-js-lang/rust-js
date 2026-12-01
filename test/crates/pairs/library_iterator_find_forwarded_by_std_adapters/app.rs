//! A consumer's `rev()` of a library's iterator that writes its own `find`
//! and `rfind`, and `fuse()` of one that writes `find`, run them as std's
//! `Rev` and `Fuse` forward them, called here or by generic code given the
//! adapter, in both builds (#2653).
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
}
