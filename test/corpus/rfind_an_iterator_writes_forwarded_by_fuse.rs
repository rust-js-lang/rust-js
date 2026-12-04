// An iterator of the crate's whose impl of `DoubleEndedIterator` writes its
// own `rfind` runs it inside std's `fuse()`, whose `Fuse::rfind` is its
// source's `rfind`, let go where that gives `None`, as std's
// `and_then_or_clear` drops it: called there, held, or by generic code
// given the fuse, or making it of its own `I`, as Rust does. The fuse's
// value carries it, `ownRfind`, given where its back is (`$knowing`), as
// its `next_back` is (#2653), and its `Iterator` dictionary carries it too,
// so generic code given it as it is, a field's `W<I>` or std's compiled
// `Rev` of it, runs it; and generic code's `find` of a `rev()` of it,
// which is its `rfind`, as Rust's `Rev::find` is. Of a range, std's
// default.
use std::iter::Fuse;
struct Loud(&'static str);
impl Drop for Loud {
    fn drop(&mut self) {
        println!("drop {}", self.0);
    }
}

struct C(u32);
impl Iterator for C {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(self.0)
    }
}
impl DoubleEndedIterator for C {
    fn next_back(&mut self) -> Option<u32> {
        self.next()
    }
    fn rfind<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> {
        println!("own rfind at {}", self.0);
        Some(44)
    }
}

// Its own `rfind` finds nothing, so a fuse lets it go, which drops it.
struct N(&'static str);
impl Iterator for N {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        None
    }
}
impl DoubleEndedIterator for N {
    fn next_back(&mut self) -> Option<u32> {
        None
    }
    fn rfind<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> {
        println!("{}'s own rfind: none", self.0);
        None
    }
}
impl Drop for N {
    fn drop(&mut self) {
        println!("drop {}", self.0);
    }
}

struct W<I>(I);
impl<I: DoubleEndedIterator<Item = u32>> W<I> {
    fn last_over(&mut self) -> Option<u32> {
        self.0.rfind(|x| *x > 1)
    }
}
struct F(Fuse<C>);
impl F {
    fn last_over(&mut self) -> Option<u32> {
        self.0.rfind(|x| *x > 1)
    }
}

fn fnd<I: Iterator<Item = u32>>(mut it: I) -> Option<u32> {
    it.find(|x| *x > 1)
}
fn rf<I: DoubleEndedIterator<Item = u32>>(mut it: I) -> Option<u32> {
    it.rfind(|x| *x > 1)
}
fn rf_again<I: DoubleEndedIterator<Item = u32>>(it: I) -> Option<u32> {
    rf(it)
}
fn fused_back<I: DoubleEndedIterator<Item = u32>>(it: I) -> Option<u32> {
    it.fuse().rfind(|x| *x > 1)
}

fn main() {
    println!("{:?}", C(0).fuse().rfind(|x| *x > 1));
    println!("{:?}", rf(C(0).fuse()));
    println!("{:?}", rf_again(C(0).fuse()));
    println!("{:?}", fused_back(C(0)));
    println!("{:?}", fused_back(0..4));
    let mut held = C(1).fuse();
    println!("{:?}", held.rfind(|x| *x > 1));
    println!("{:?}", held.next_back());
    println!("{:?}", held.next());
    let mut gone = N("held").fuse();
    println!("{:?}", gone.rfind(|x| *x > 1));
    println!("after the held rfind");
    println!("{:?}", gone.next_back());
    println!("{:?}", N("made").fuse().rfind(|x| *x > 1));
    println!("{:?}", rf(N("generic").fuse()));
    println!("{:?}", (0..4).fuse().rfind(|x| *x > 1));
    let l = Loud("rfind's");
    println!(
        "{:?}",
        C(0).fuse().rfind(move |x| {
            let _ = &l;
            *x > 1
        })
    );
    let l = Loud("let go's");
    println!(
        "{:?}",
        N("closured").fuse().rfind(move |x| {
            let _ = &l;
            *x > 1
        })
    );
    // Held by a field, generic or not, or inside std's `rev()`.
    println!("{:?}", W(C(0).fuse()).last_over());
    println!("{:?}", F(C(0).fuse()).last_over());
    println!("{:?}", W(N("in a field").fuse()).last_over());
    println!("{:?}", C(0).fuse().rev().find(|x| *x > 1));
    println!("{:?}", fnd(C(0).fuse().rev()));
    // Generic code's `find` of a `rev()`, which is its source's `rfind`, of
    // an iterator that writes that alone.
    println!("{:?}", fnd(C(0).rev()));
    println!("{:?}", fnd(C(0).chain(C(0)).rev()));
    for mut fused in vec![C(0).fuse(), C(2).fuse()] {
        println!("{:?}", fused.rfind(|x| *x > 1));
    }
}
