//! A library's generic code that calls `Iterator`'s provided methods on its
//! `I`, given by its consumer an iterator whose impl writes its own: Rust's
//! dispatch runs the consumer's, which the library, compiled before it,
//! never saw, so the consumer compiles that function itself (ADR 0914),
//! through a private function and a public one too, and one the consumer's
//! own generic code passes its `I` on to, and `DoubleEndedIterator`'s
//! `rfind` (#2653). A function that calls none, `counted`, is its
//! library's export (#2414).
pub fn halves<I: Iterator<Item = u32>>(it: I) -> (Vec<u32>, Vec<u32>) {
    it.partition(|n| n % 2 == 0)
}

pub fn at_two<I: Iterator<Item = u32>>(mut it: I) -> Option<usize> {
    it.position(|n| n == 2)
}

fn first_over<I: Iterator<Item = u32>>(mut it: I, low: u32) -> Option<u32> {
    it.find(|n| *n > low)
}

pub fn first_over_one<I: Iterator<Item = u32>>(it: I) -> Option<u32> {
    first_over(it, 1)
}

pub fn at_two_again<I: Iterator<Item = u32>>(it: I) -> Option<usize> {
    at_two(it)
}

pub fn at_three<I: Iterator<Item = u32>>(mut it: I) -> Option<usize> {
    it.position(|n| n == 3)
}

pub fn last_over_one<I: DoubleEndedIterator<Item = u32>>(mut it: I) -> Option<u32> {
    it.rfind(|n| *n > 1)
}

pub fn counted<I: Iterator<Item = u32>>(it: I) -> usize {
    it.count()
}
