//! A consumer's iterator that writes its own `all`, given to a library's
//! generic `is_sorted_by()` and `is_sorted()`, compiled where none wrote
//! one, each running it as std's `is_sorted_by` does past its first item;
//! and a range given to them, which runs none (#2738).
struct C(u32);

impl Iterator for C {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(self.0)
    }
    fn all<F: FnMut(u32) -> bool>(&mut self, mut f: F) -> bool {
        println!("app own all at {}", self.0);
        f(0)
    }
}

pub fn main() {
    println!("{}", dep::sorted_by(C(0)));
    println!("{}", dep::sorted(C(0)));
    println!("{}", dep::sorted_by(0..3));
    println!("{}", dep::sorted([3, 1].into_iter()));
}
