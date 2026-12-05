//! A consumer's `is_sorted_by()` and `is_sorted()` of a library's iterator
//! that writes its own `all`, called here or by generic code, its own or
//! the library's, and the library's generic code given the consumer's
//! iterator that writes one, each running the iterator's own as std's
//! `is_sorted_by` does past its first item (#2738).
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

fn sorted_by<I: Iterator<Item = u32>>(it: I) -> bool {
    it.is_sorted_by(|a, b| a >= b)
}

pub fn main() {
    println!("{}", dep::L(0).is_sorted_by(|a, b| a <= b));
    println!("{}", dep::L(0).is_sorted());
    println!("{}", sorted_by(dep::L(0)));
    println!("{}", dep::sorted_by(dep::L(0)));
    println!("{}", dep::sorted(dep::L(0)));
    println!("{}", dep::sorted_by(C(0)));
    println!("{}", dep::sorted(C(0)));
    println!("{}", dep::sorted_by(0..3));
}
