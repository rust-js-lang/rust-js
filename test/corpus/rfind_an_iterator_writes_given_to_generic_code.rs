//@ library-differs
// Generic code's `rfind` of an iterator of the crate's whose impl of
// `DoubleEndedIterator` writes its own `rfind` runs it, as Rust's dispatch
// does: the value carries it, `ownRfind`, beside its `ownFind`. Of a `&mut`
// or a `Box` of it, or a `peekable()` of it, std's default over its
// `next_back`, as std's impls for them write no `rfind` and pass none on;
// of a range, std's default (#2653).
struct Counter(u32);

impl Iterator for Counter {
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

impl DoubleEndedIterator for Counter {
    fn next_back(&mut self) -> Option<u32> {
        self.next()
    }
    fn rfind<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> {
        println!("own rfind at {}", self.0);
        Some(44)
    }
}

fn last_over_one<I: DoubleEndedIterator<Item = u32>>(mut it: I) -> Option<u32> {
    it.rfind(|x| *x > 1)
}

fn both_over_one<I: DoubleEndedIterator<Item = u32>>(mut it: I) -> (Option<u32>, Option<u32>) {
    let first = it.find(|x| *x > 1);
    (first, it.rfind(|x| *x > 1))
}

struct Held<I>(I);

impl<I: DoubleEndedIterator<Item = u32>> Held<I> {
    fn last_even(&mut self) -> Option<u32> {
        self.0.rfind(|x| x % 2 == 0)
    }
}

fn main() {
    println!("{:?}", last_over_one(Counter(0)));
    println!("{:?}", last_over_one(0..4));
    println!("{:?}", both_over_one(Counter(1)));
    println!("{:?}", both_over_one(0..4));
    let mut counter = Counter(0);
    println!("{:?}", last_over_one(&mut counter));
    println!("{:?}", counter.next());
    println!("{:?}", last_over_one(Box::new(Counter(0))));
    println!("{:?}", last_over_one(Counter(0).peekable()));
    println!("{:?}", both_over_one(Counter(0).peekable()));
    println!("{:?}", Held(Counter(2)).last_even());
    println!("{:?}", Held(1..6).last_even());
}
