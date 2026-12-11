// Std's `max`, `min`, `max_by` and `min_by` are `self.reduce(..)`: of an
// iterator that writes its own `reduce`, they run it, called of it or by
// generic code, given what std's default gives it (#2742).
use std::cmp::Ordering;

// Its own `reduce` ignores what it's given.
struct Ignores(u32);

impl Iterator for Ignores {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(self.0)
    }
    fn reduce<F: FnMut(u32, u32) -> u32>(self, _f: F) -> Option<u32> {
        println!("own reduce");
        None
    }
}

// Its own `reduce` folds with what it's given, from its last item back, so
// what std's default gives it decides which of two equal ones is kept.
#[derive(Debug)]
struct Tagged {
    key: u32,
    tag: char,
}

impl Drop for Tagged {
    fn drop(&mut self) {
        println!("drop {}{}", self.key, self.tag);
    }
}

impl PartialEq for Tagged {
    fn eq(&self, other: &Self) -> bool {
        self.key == other.key
    }
}

impl Eq for Tagged {}

impl PartialOrd for Tagged {
    fn partial_cmp(&self, other: &Self) -> Option<Ordering> {
        Some(self.cmp(other))
    }
}

impl Ord for Tagged {
    fn cmp(&self, other: &Self) -> Ordering {
        self.key.cmp(&other.key)
    }
}

struct Backwards(Vec<Tagged>);

impl Iterator for Backwards {
    type Item = Tagged;
    fn next(&mut self) -> Option<Tagged> {
        self.0.pop()
    }
    fn reduce<F: FnMut(Tagged, Tagged) -> Tagged>(mut self, mut f: F) -> Option<Tagged> {
        println!("own reduce of {}", self.0.len());
        let mut kept = self.0.remove(0);
        while !self.0.is_empty() {
            let next = self.0.remove(0);
            kept = f(kept, next);
        }
        Some(kept)
    }
}

fn tagged() -> Backwards {
    Backwards(vec![
        Tagged { key: 2, tag: 'a' },
        Tagged { key: 5, tag: 'b' },
        Tagged { key: 1, tag: 'c' },
        Tagged { key: 5, tag: 'd' },
        Tagged { key: 1, tag: 'e' },
    ])
}

// What a comparator holds, dropped with it.
struct Loud(&'static str);

impl Drop for Loud {
    fn drop(&mut self) {
        println!("drop {}", self.0);
    }
}

fn mx<I: Iterator<Item = u32>>(it: I) -> Option<u32> {
    it.max()
}

fn mn<I: Iterator<Item = u32>>(it: I) -> Option<u32> {
    it.min()
}

fn mxb<I: Iterator<Item = u32>>(it: I) -> Option<u32> {
    it.max_by(|a, b| a.cmp(b))
}

fn mnb<I: Iterator<Item = u32>>(it: I) -> Option<u32> {
    it.min_by(|a, b| a.cmp(b))
}

fn extremes<T: Ord + std::fmt::Debug, I: Iterator<Item = T>>(make: impl Fn() -> I) {
    println!("max {:?}", make().max());
    println!("min {:?}", make().min());
    let held = Loud("compare of max_by");
    println!(
        "max_by {:?}",
        make().max_by(|a, b| {
            let _ = &held;
            a.cmp(b)
        })
    );
    let held = Loud("compare of min_by");
    println!(
        "min_by {:?}",
        make().min_by(move |a, b| {
            let _ = &held;
            a.cmp(b)
        })
    );
    println!("max_by reversed {:?}", make().max_by(|a, b| b.cmp(a)));
}

fn main() {
    println!("{:?}", mx(Ignores(0)));
    println!("{:?}", mn(Ignores(0)));
    println!("{:?}", mxb(Ignores(0)));
    println!("{:?}", mnb(Ignores(0)));
    // Of std's iterator, which writes no `reduce`, generic code's are std's.
    println!("{:?} {:?}", mx(vec![3, 9, 4].into_iter()), mnb(1..4));

    // Called of it, not through generic code.
    println!("{:?}", Ignores(0).max());
    println!("{:?}", Ignores(0).min_by(|a, b| b.cmp(a)));

    // Equal ones: `max` keeps the later, `min` the earlier, each other one
    // dropped as it's passed over.
    extremes(tagged);
    println!("called max {:?}", tagged().max());
    let held = Loud("compare called");
    println!(
        "called min_by {:?}",
        tagged().min_by(move |a, b| {
            let _ = &held;
            a.cmp(b)
        })
    );
    println!("end");
}
