// An iterator of the crate's whose impl writes its own `find` and `rfind`
// runs them inside std's `rev()`, whose `Rev::find` is its source's
// `rfind` and `Rev::rfind` its `find`, and one that writes `find` inside
// a `fuse()`, whose `Fuse::find` is its source's: called there, held, or
// by generic code given the adapter, or making it of its own `I`, as Rust
// does. The adapter's value carries what it forwards, `ownFind`, as the
// crate's iterator's does (#2653). Of a range, std's default.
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
// Writes `find` alone, which a `fuse()` forwards.
struct F(u32);
impl Iterator for F {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(self.0)
    }
    fn find<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> {
        println!("F's own find at {}", self.0);
        Some(77)
    }
}
// Writes `rfind`, and drops what it holds: closed to drop it, it's the
// same value, which carries its own still.
struct D(u32);

impl Iterator for D {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(self.0)
    }
}

impl DoubleEndedIterator for D {
    fn next_back(&mut self) -> Option<u32> {
        self.next()
    }
    fn rfind<P: FnMut(&u32) -> bool>(&mut self, _p: P) -> Option<u32> {
        println!("D's own rfind at {}", self.0);
        Some(55)
    }
}

impl Drop for D {
    fn drop(&mut self) {
        println!("drop D at {}", self.0);
    }
}

fn fnd<I: Iterator<Item = u32>>(mut it: I) -> Option<u32> {
    it.find(|x| *x > 1)
}
fn reversed<I: DoubleEndedIterator<Item = u32>>(it: I) -> Option<u32> {
    it.rev().find(|x| *x > 1)
}
fn main() {
    println!("{:?}", C(0).rev().find(|x| *x > 1));
    println!("{:?}", C(0).rev().rfind(|x| *x > 1));
    println!("{:?}", fnd(C(0).rev()));
    println!("{:?}", reversed(C(0)));
    println!("{:?}", reversed(0..4));
    let mut r = C(1).rev();
    println!("{:?}", r.find(|x| *x > 1));
    println!("{:?}", r.next());
    println!("{:?}", F(0).fuse().find(|x| *x > 1));
    println!("{:?}", fnd(F(0).fuse()));
    let mut f = F(0).fuse();
    println!("{:?}", f.find(|x| *x > 1));
    println!("{:?}", f.next());
    println!("{:?}", fnd(D(0).rev()));
    println!("{:?}", reversed(D(0)));
    println!("{:?}", D(0).rev().find(|x| *x > 1));
    println!("{:?}", (0..4).rev().find(|x| *x > 1));
    println!("{:?}", (0..4).fuse().find(|x| *x > 1));
}
