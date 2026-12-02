// Generic code's dispatched call of a provided method an impl writes,
// `$provided`, given a `move` closure that owns a value with a destructor,
// drops it once, as Rust does: the impl's own drops what it's given
// itself, where it drops it (as it returns, first, or as it panics), and
// std's default, of a range, drops it after it; the caller drops neither
// (#2669). Through nested generic callers, a `for_each` and a `reduce`, a
// closure lent by `&mut` (never dropped), the accumulator and closure of
// an own `fold`, the closure of std's `Rev::find`, which forwards to the
// iterator's own `rfind` (std's compiled body, made of a known type or by
// generic code), one given through `by_ref()`, and an iterator with a
// destructor its own `count` and `last` take by value.
use std::panic::{AssertUnwindSafe, catch_unwind};

struct Loud(&'static str);
impl Drop for Loud {
    fn drop(&mut self) {
        println!("drop {}", self.0);
    }
}

// Writes its own `find`, which drops what it's given as it returns;
// its own `position`, which drops it first; its own `any`, which calls it;
// its own `fold`; its own `all`, which panics; its own `for_each` and
// `reduce`.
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
    fn position<P: FnMut(u32) -> bool>(&mut self, p: P) -> Option<usize> {
        drop(p);
        println!("own position after its drop");
        Some(7)
    }
    fn any<F: FnMut(u32) -> bool>(&mut self, mut f: F) -> bool {
        let r = f(9);
        println!("own any called it: {r}");
        r
    }
    fn fold<B, F: FnMut(B, u32) -> B>(self, init: B, mut f: F) -> B {
        println!("own fold");
        f(init, 5)
    }
    fn all<F: FnMut(u32) -> bool>(&mut self, _f: F) -> bool {
        let _g = Loud("own all's guard");
        panic!("own all panics");
    }
    fn for_each<F: FnMut(u32)>(self, _f: F) {
        println!("own for_each");
    }
    fn reduce<F: FnMut(u32, u32) -> u32>(self, _f: F) -> Option<u32> {
        println!("own reduce");
        Some(2)
    }
}

fn fnd<I: Iterator<Item = u32>>(mut it: I) -> Option<u32> {
    let l = Loud("find's");
    let r = it.find(move |x| {
        let _ = &l;
        *x > 1
    });
    println!("after find");
    r
}

fn pos<I: Iterator<Item = u32>>(mut it: I) -> Option<usize> {
    let l = Loud("position's");
    let r = it.position(move |x| {
        let _ = &l;
        x > 1
    });
    println!("after position");
    r
}

fn any_of<I: Iterator<Item = u32>>(mut it: I) -> bool {
    let l = Loud("any's");
    let r = it.any(move |x| {
        let l = &l;
        println!("closure of {} at {x}", l.0);
        x > 1
    });
    println!("after any");
    r
}

fn folded<I: Iterator<Item = u32>>(it: I) -> u32 {
    let l = Loud("fold's");
    let r = it.fold(Loud("init"), move |acc, x| {
        let l = &l;
        println!("fold closure of {} at {x} with {}", l.0, acc.0);
        acc
    });
    println!("after fold of {}", r.0);
    5
}

fn all_of<I: Iterator<Item = u32>>(mut it: I) -> bool {
    let _before = Loud("all's caller's local");
    let l = Loud("all's");
    let r = it.all(move |x| {
        let _ = &l;
        x > 1
    });
    println!("after all");
    r
}

// A by-value consumer's function, which std's moves into its fold.
fn each<I: Iterator<Item = u32>>(it: I) {
    let l = Loud("for_each's");
    it.for_each(move |x| {
        let _ = &l;
        let _ = x;
    });
    println!("after for_each");
}

fn reduced<I: Iterator<Item = u32>>(it: I) -> Option<u32> {
    let l = Loud("reduce's");
    let r = it.reduce(move |a, b| {
        let _ = &l;
        a + b
    });
    println!("after reduce");
    r
}

// Nested generic callers.
fn outer<I: Iterator<Item = u32>>(it: I) -> Option<u32> {
    let _o = Loud("outer's");
    middle(it)
}
fn middle<I: Iterator<Item = u32>>(it: I) -> Option<u32> {
    fnd(it)
}

// A by-reference closure, not moved: nothing of it dropped.
fn by_ref<I: Iterator<Item = u32>>(mut it: I) -> Option<u32> {
    let l = Loud("by-ref's");
    let mut p = |x: &u32| {
        let _ = &l;
        *x > 1
    };
    let r = it.find(&mut p);
    println!("after find by ref");
    r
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

// An iterator with a destructor that writes its own `count` and `last`,
// which take it by value.
struct D(u32);
impl Drop for D {
    fn drop(&mut self) {
        println!("drop D at {}", self.0);
    }
}
impl Iterator for D {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(self.0)
    }
    fn count(self) -> usize {
        println!("own count");
        9
    }
    fn last(self) -> Option<u32> {
        println!("own last");
        Some(9)
    }
}

fn counted<I: Iterator<Item = u32>>(it: I) -> usize {
    let r = it.count();
    println!("after count");
    r
}
fn lasted<I: Iterator<Item = u32>>(it: I) -> Option<u32> {
    let r = it.last();
    println!("after last");
    r
}

fn rev_find<I: DoubleEndedIterator<Item = u32>>(it: I) -> Option<u32> {
    let l = Loud("rev's");
    let r = it.rev().find(move |x| {
        let _ = &l;
        *x > 1
    });
    println!("after rev find");
    r
}

fn lent_find<I: Iterator<Item = u32>>(mut it: I) -> Option<u32> {
    let l = Loud("lent's");
    let r = it.by_ref().find(move |x| {
        let _ = &l;
        *x > 1
    });
    println!("after lent find");
    r
}

fn main() {
    println!("{:?}", fnd(C(0)));
    println!("{:?}", fnd(0..4));
    println!("{:?}", pos(C(0)));
    println!("{:?}", pos(0..4));
    println!("{}", any_of(C(0)));
    println!("{}", any_of(0..4));
    println!("{}", folded(C(0)));
    println!("{}", folded(0..2));
    each(C(0));
    each(0..4);
    println!("{:?}", reduced(C(0)));
    println!("{:?}", reduced(0..4));
    println!("{:?}", outer(C(0)));
    println!("{:?}", outer(0..4));
    println!("{:?}", by_ref(C(0)));
    println!("{:?}", by_ref(0..4));
    let r = catch_unwind(AssertUnwindSafe(|| all_of(C(0))));
    println!("caught: {}", r.is_err());
    println!("{}", all_of(0..4));
    let l = Loud("concrete rev's");
    let r = C(0).rev().find(move |x| {
        let _ = &l;
        *x > 1
    });
    println!("after concrete rev find: {r:?}");
    println!("{:?}", rev_find(C(0)));
    println!("{:?}", rev_find(0..4));
    println!("{:?}", lent_find(C(0)));
    println!("{:?}", lent_find(0..4));
    println!("{}", counted(D(0)));
    println!("{:?}", lasted(D(0)));
    println!("{}", counted(0..4));
}
