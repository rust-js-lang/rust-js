//@ library-differs
// An iterator of the crate's whose impl writes its own `find` and `rfind`
// runs them where it's called itself, and std's default over the `next` of
// std's adapters that write neither, `peekable()`, `skip()`, `take()`,
// `enumerate()`, `by_ref()` and a `Box`, as Rust does; generic code given
// one dispatches to what it writes. std's iterators that hold none of the
// crate's pass none on. Where std's adapter forwards one to it, `rev()`'s
// and `fuse()`'s are `find_an_iterator_writes_forwarded_by_rev_and_fuse`'s,
// and `chain()`'s is refused until rust-js's form carries it (#2653).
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

fn first_over_one<I: Iterator<Item = u32>>(mut it: I) -> Option<u32> {
    it.find(|x| *x > 1)
}

fn main() {
    println!("{:?}", Counter(0).find(|x| *x > 1));
    println!("{:?}", Counter(0).rfind(|x| *x > 1));
    println!("{:?}", Counter(0).peekable().find(|x| *x > 1));
    println!("{:?}", Counter(0).peekable().rfind(|x| *x > 1));
    println!("{:?}", Counter(0).skip(1).find(|x| *x > 1));
    println!("{:?}", Counter(0).take(5).find(|x| *x > 1));
    println!("{:?}", Counter(0).enumerate().find(|(_, x)| *x > 1));
    println!("{:?}", Counter(0).by_ref().find(|x| *x > 1));
    println!("{:?}", Box::new(Counter(0)).find(|x| *x > 1));
    println!("{:?}", (0..4).fuse().rev().find(|x| *x > 1));
    println!("{:?}", (0..4).chain(5..7).rfind(|x| *x < 6));
    println!("{:?}", first_over_one(Counter(0)));
    println!("{:?}", first_over_one(Counter(0).peekable()));
    println!("{:?}", first_over_one((0..4).rev()));
    let mut held = Counter(1);
    println!("{:?} {:?}", held.by_ref().skip(0).find(|x| *x > 1), held.next());
}
