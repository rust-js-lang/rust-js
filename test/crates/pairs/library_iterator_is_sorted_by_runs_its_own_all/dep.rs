//! A library's iterator that writes its own `all`, which std's
//! `is_sorted_by` calls past its first item, and the library's generic
//! code that calls `is_sorted_by()` and `is_sorted()` of what it's given
//! (#2738).
pub struct L(pub u32);

impl Iterator for L {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(4 - self.0)
    }
    fn all<F: FnMut(u32) -> bool>(&mut self, mut f: F) -> bool {
        println!("lib own all at {}", self.0);
        f(9)
    }
}

pub fn sorted_by<I: Iterator<Item = u32>>(it: I) -> bool {
    it.is_sorted_by(|a, b| a <= b)
}

pub fn sorted<I: Iterator>(it: I) -> bool
where
    I::Item: PartialOrd,
{
    it.is_sorted()
}
