//! A consumer's `is_sorted()` of a library's iterator that writes its own
//! `is_sorted_by`, called here or by generic code, its own or the
//! library's, and the library's generic `is_sorted()` given the consumer's
//! iterator that writes one, each running the iterator's own as std's
//! `is_sorted` does, in both builds (#2653).
struct C(u32);

impl Iterator for C {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(4 - self.0)
    }
    fn is_sorted_by<F: FnMut(&u32, &u32) -> bool>(self, mut compare: F) -> bool {
        println!("app own is_sorted_by from {}", self.0);
        compare(&3, &3)
    }
}

fn sorted<I: Iterator<Item = u32>>(it: I) -> bool {
    it.is_sorted()
}

pub fn main() {
    println!("{}", dep::L(0).is_sorted());
    println!("{}", sorted(dep::L(0)));
    println!("{}", dep::sorted(dep::L(0)));
    println!("{}", dep::sorted(C(0)));
    println!("{}", dep::sorted(0..3));
    println!("{}", dep::sorted([3, 1].into_iter()));
}
