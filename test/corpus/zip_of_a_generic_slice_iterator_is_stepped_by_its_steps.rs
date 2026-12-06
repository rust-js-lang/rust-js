// Generic code's `zip` of a slice's iterator, a type parameter's value
// given no dictionary of its own, steps it as a JS iterator, which reads
// nothing by index: std's compiled `Zip` is told it isn't
// `TrustedRandomAccess`, the form's answer, never `Copied<slice::Iter>`'s,
// whose index path would read what isn't there, `NaN`, on either side. A
// range is std's own struct in the build of std's iterators, read by index
// as std reads it, so it's a slice's that shows the form's answer (#2434,
// #2749).
struct Count(u32);

impl Iterator for Count {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(self.0)
    }
}

fn pairs<I: Iterator<Item = u32>, J: IntoIterator<Item = u32>>(it: I, arg: J) -> Vec<(u32, u32)> {
    it.zip(arg).collect()
}

fn both<I: Iterator<Item = u32>, J: Iterator<Item = u32>>(it: I, other: J) -> Vec<(u32, u32)> {
    it.zip(other).collect()
}

fn extended<I: Iterator<Item = u32>>(it: I) -> Vec<u32> {
    let mut v = vec![0];
    v.extend(it);
    v
}

fn main() {
    let v = vec![1u32, 2, 3];
    println!("{:?}", pairs(v.iter().copied(), vec![4u32, 5, 6]));
    println!("{:?}", pairs(v.clone().into_iter(), vec![4u32, 5, 6]));
    println!("{:?}", pairs(1..4u32, 5..8u32));
    println!("{:?}", both(1..4u32, v.iter().copied()));
    println!("{:?}", both(v.iter().copied(), 5..8u32));
    println!("{:?}", both(v.iter().copied(), v.iter().rev().copied()));
    println!("{:?}", extended(Count(0).take_while(|_| true)));
}
