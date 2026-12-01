//@ library-differs
// A `rev()` of an iterator of the crate's whose impl writes its own `find`
// and `rfind`, made knowing its back, `rev().rfind(p)`, or held and
// stepped from both ends: its `rfind` is `Rev::rfind`, its source's own
// `find`, and its `find` its source's `rfind`, as Rust's are (#2653).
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

fn main() {
    println!("{:?}", Counter(0).rev().rfind(|x| *x > 1));
    let mut held = Counter(1).rev();
    println!("{:?}", held.rfind(|x| *x > 1));
    println!("{:?}", held.next_back());
    println!("{:?}", held.find(|x| *x > 1));
}
