// An iterator of the crate's whose impl writes its own `find` and `rfind`
// runs them inside std's `chain()`, whose `Chain::find` is each side's
// `find`, front then back, and `Chain::rfind` each side's `rfind`, back
// then front, a side that gives `None` let go before the other is asked,
// as std's `and_then_or_clear` drops it: called there, held, or by generic
// code given the chain, or making it of its own `I`, as Rust does. The
// chain's value carries what it forwards, `ownFind` and `ownRfind`, as the
// crate's iterator's does (#2653). A closure that owns what drops is
// dropped once, by the second side's `find`, which takes it, or by the
// chain's where that side's gone; the first is lent it. Of ranges alone,
// std's default. Of items that drop, a side's default drops each it passes
// over, as std's `find` and `rfind` do. Held by a field, generic or not,
// or inside std's `rev()`, `fuse()` or another chain, the same, its
// `Iterator` dictionary carrying what it forwards.
use std::iter::Chain;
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
    fn find<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> {
        println!("own find at {}", self.0);
        Some(88)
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

// Its own `find` and `rfind` find nothing, so a chain lets it go, which
// drops it, and asks the other side.
struct N(&'static str);
impl Iterator for N {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        None
    }
    fn find<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> {
        println!("{}'s own find: none", self.0);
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

// Its own `find` and `rfind` find nothing, of items that drop; and one
// that writes neither, whose items drop.
struct Gone;
impl Iterator for Gone {
    type Item = Loud;
    fn next(&mut self) -> Option<Loud> {
        None
    }
    fn find<P: FnMut(&Loud) -> bool>(&mut self, _p: P) -> Option<Loud> {
        println!("Gone's own find");
        None
    }
}
impl DoubleEndedIterator for Gone {
    fn next_back(&mut self) -> Option<Loud> {
        None
    }
    fn rfind<P: FnMut(&Loud) -> bool>(&mut self, _p: P) -> Option<Loud> {
        println!("Gone's own rfind");
        None
    }
}
struct Louds(u32);
impl Iterator for Louds {
    type Item = Loud;
    fn next(&mut self) -> Option<Loud> {
        self.0 += 1;
        (self.0 <= 3).then_some(Loud(["one", "two", "three"][self.0 as usize - 1]))
    }
}
impl DoubleEndedIterator for Louds {
    fn next_back(&mut self) -> Option<Loud> {
        self.next()
    }
}

struct W<I>(I);
impl<I: DoubleEndedIterator<Item = u32>> W<I> {
    fn first_over(&mut self) -> Option<u32> {
        self.0.find(|x| *x > 1)
    }
    fn last_over(&mut self) -> Option<u32> {
        self.0.rfind(|x| *x > 1)
    }
}
struct K(Chain<C, C>);
impl K {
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
fn found_loud<I: Iterator<Item = Loud>>(mut it: I) -> Option<&'static str> {
    it.find(|l| l.0 == "three").map(|l| l.0)
}
fn chained<I: Iterator<Item = u32>>(it: I, other: I) -> Option<u32> {
    it.chain(other).find(|x| *x > 1)
}
fn chained_back<I: DoubleEndedIterator<Item = u32>>(it: I, other: I) -> Option<u32> {
    it.chain(other).rfind(|x| *x > 1)
}

fn main() {
    println!("{:?}", C(0).chain(C(0)).find(|x| *x > 1));
    println!("{:?}", C(0).chain(C(0)).rfind(|x| *x > 1));
    println!("{:?}", (0..4).chain(C(0)).find(|x| *x > 1));
    println!("{:?}", (0..1).chain(C(0)).find(|x| *x > 1));
    println!("{:?}", (0..4).chain(C(0)).rfind(|x| *x > 1));
    println!("{:?}", C(0).chain(0..4).find(|x| *x > 1));
    println!("{:?}", C(0).chain(0..1).rfind(|x| *x > 1));
    println!("{:?}", fnd(C(0).chain(C(0))));
    println!("{:?}", rf(C(0).chain(C(0))));
    println!("{:?}", fnd((0..1).chain(C(0))));
    println!("{:?}", rf((0..4).chain(C(0))));
    println!("{:?}", chained(C(0), C(0)));
    println!("{:?}", chained_back(C(0), C(0)));
    println!("{:?}", chained(0..1, 0..4));
    let mut held = C(0).chain(C(5));
    println!("{:?}", held.find(|x| *x > 1));
    println!("{:?}", held.next());
    println!("{:?}", held.rfind(|x| *x > 1));
    println!("{:?}", held.next_back());
    // A side that finds nothing is let go, dropped, before the other's asked.
    println!("{:?}", N("front").chain(N("back")).find(|x| *x > 1));
    println!("{:?}", N("front").chain(N("back")).rfind(|x| *x > 1));
    println!("{:?}", fnd(N("generic front").chain(N("generic back"))));
    let mut gone = N("held front").chain(N("held back"));
    println!("{:?}", gone.find(|x| *x > 1));
    println!("after the held find");
    println!("{:?}", gone.next());
    drop(gone);
    println!("{:?}", (0..4).chain(0..4).find(|x| *x > 2));
    println!("{:?}", (0..4).chain(0..4).rfind(|x| *x > 2));
    // What the closure owns, dropped once.
    let l = Loud("found by the front");
    println!(
        "{:?}",
        C(0).chain(C(0)).find(move |x| {
            let _ = &l;
            *x > 1
        })
    );
    let l = Loud("given the back");
    println!(
        "{:?}",
        N("lent").chain(C(0)).find(move |x| {
            let _ = &l;
            *x > 1
        })
    );
    let l = Loud("rfind's");
    println!(
        "{:?}",
        C(0).chain(N("taken")).rfind(move |x| {
            let _ = &l;
            *x > 1
        })
    );
    // A side's default drops each it passes over.
    println!("{:?}", Gone.chain(Louds(0)).find(|l| l.0 == "three").map(|l| l.0));
    println!("{:?}", Louds(0).chain(Gone).rfind(|l| l.0 == "three").map(|l| l.0));
    println!("{:?}", found_loud(Gone.chain(Louds(0))));
    println!(
        "{:?}",
        Gone.chain(vec![Loud("a"), Loud("b"), Loud("c")])
            .find(|l| l.0 == "b")
            .map(|l| l.0)
    );
    // Held by a field, generic or not, or inside std's other adapters.
    println!("{:?}", W(C(0).chain(C(0))).first_over());
    println!("{:?}", W(C(0).chain(C(0))).last_over());
    println!("{:?}", K(C(0).chain(C(0))).last_over());
    println!("{:?}", C(0).chain(C(0)).rev().find(|x| *x > 1));
    println!("{:?}", rf(C(0).chain(C(0)).fuse()));
    println!("{:?}", rf(C(0).fuse().chain(C(0).fuse())));
    println!("{:?}", fnd(C(0).chain(C(0)).chain(C(0))));
    println!("{:?}", rf(N("first").chain(N("second")).chain(C(0))));
}
