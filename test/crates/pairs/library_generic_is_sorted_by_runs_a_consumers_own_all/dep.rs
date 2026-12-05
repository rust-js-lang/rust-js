//! A library's generic code that calls `is_sorted_by()` and `is_sorted()`
//! of what it's given, compiled where no iterator writes its own `all`
//! (#2738).
pub fn sorted_by<I: Iterator<Item = u32>>(it: I) -> bool {
    it.is_sorted_by(|a, b| a <= b)
}

pub fn sorted<I: Iterator>(it: I) -> bool
where
    I::Item: PartialOrd,
{
    it.is_sorted()
}
