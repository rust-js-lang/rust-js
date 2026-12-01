//@ library-differs
// Generic code's `next()` of std's adapter whose `next` is its source's
// provided method, `Filter`'s and `SkipWhile`'s its `find`, `FilterMap`'s
// its `find_map`, and its `next_back()`, `Filter`'s its `rfind`, given an
// iterator of the crate's that writes its own, runs it, as Rust does:
// std's compiled bodies dispatch each to what their source carries, as
// `@rust-js/std`'s build can't see what its consumers write (#2653). Of a
// range, std's default.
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
    fn find_map<B, F: FnMut(u32) -> Option<B>>(&mut self, _f: F) -> Option<B> {
        println!("own find_map at {}", self.0);
        None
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

fn first<I: Iterator<Item = u32>>(mut it: I) -> Option<u32> {
    it.next()
}

fn last<I: DoubleEndedIterator<Item = u32>>(mut it: I) -> Option<u32> {
    it.next_back()
}

// Of what generic code holds, a JS iterator, which carries its own.
fn first_over_one<I: Iterator<Item = u32>>(it: I) -> Option<u32> {
    first(it.filter(|x| *x > 1))
}

fn main() {
    println!("{:?}", first(Counter(0).filter(|x| *x > 1)));
    println!("{:?}", first(Counter(0).skip_while(|x| *x < 2)));
    println!("{:?}", first(Counter(0).filter_map(|x| x.checked_sub(2))));
    println!("{:?}", last(Counter(0).filter(|x| *x > 1)));
    println!("{:?}", first_over_one(Counter(0)));
    println!("{:?}", first_over_one(0..4));
    println!("{:?}", first((0..4).filter(|x| *x > 1)));
    println!("{:?}", last((0..4).filter(|x| *x > 1)));
}
