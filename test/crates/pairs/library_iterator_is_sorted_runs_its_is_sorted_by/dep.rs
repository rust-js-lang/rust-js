//! A library's iterator that writes its own `is_sorted_by`, which std's
//! `is_sorted` calls, and the library's generic code that calls
//! `is_sorted()` of what it's given (#2653).
pub struct L(pub u32);

impl Iterator for L {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(4 - self.0)
    }
    fn is_sorted_by<F: FnMut(&u32, &u32) -> bool>(self, mut compare: F) -> bool {
        println!("lib own is_sorted_by from {}", self.0);
        compare(&1, &2)
    }
}

pub fn sorted<I: Iterator>(it: I) -> bool
where
    I::Item: PartialOrd,
{
    it.is_sorted()
}
