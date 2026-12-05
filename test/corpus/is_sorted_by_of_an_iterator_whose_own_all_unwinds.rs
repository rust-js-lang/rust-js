// `is_sorted_by` of an iterator whose impl writes its own `all`, which
// std's `is_sorted_by` gives `check`, its closure holding `last` and the
// comparison, as that `all` or the comparison panics, called of it and by
// generic code: the comparison's captures dropped where the own `all`
// drops `check` as it unwinds, then `last`, then the iterator (#2738).
use std::panic::{AssertUnwindSafe, catch_unwind};

struct Noisy(u32);

impl Drop for Noisy {
    fn drop(&mut self) {
        println!("drop {}", self.0);
    }
}

struct Panicky(Vec<u32>, bool);

impl Drop for Panicky {
    fn drop(&mut self) {
        println!("drop panicky with {:?}", self.0);
    }
}

impl Iterator for Panicky {
    type Item = Noisy;

    fn next(&mut self) -> Option<Noisy> {
        self.0.pop().map(Noisy)
    }

    fn all<F: FnMut(Noisy) -> bool>(&mut self, mut f: F) -> bool {
        while let Some(x) = self.next() {
            let kept = f(x);
            if self.1 {
                panic!("own all after {kept}");
            }
            if !kept {
                return false;
            }
        }
        true
    }
}

fn by_noisy_with<I: Iterator<Item = Noisy>>(it: I, n: Noisy) -> bool {
    it.is_sorted_by(move |a, b| {
        let n = &n;
        a.0 + n.0 <= b.0 + 8
    })
}

fn main() {
    let unwound = catch_unwind(AssertUnwindSafe(|| {
        let n = Noisy(5);
        Panicky(vec![4, 2, 1], true).is_sorted_by(move |a, b| {
            let n = &n;
            a.0 + n.0 <= b.0 + 5
        })
    }));
    println!("unwound {}", unwound.is_err());

    let unwound = catch_unwind(AssertUnwindSafe(|| by_noisy_with(Panicky(vec![4, 2, 1], true), Noisy(8))));
    println!("unwound {}", unwound.is_err());

    let unwound = catch_unwind(AssertUnwindSafe(|| {
        let n = Noisy(4);
        Panicky(vec![4, 2, 1], false).is_sorted_by(move |a, b| {
            let n = &n;
            if b.0 == 2 {
                panic!("compare at {}", b.0);
            }
            a.0 + n.0 <= b.0 + 4
        })
    }));
    println!("unwound {}", unwound.is_err());

    let sorted = Panicky(vec![3, 2, 1], false).is_sorted_by(|a, b| a.0 <= b.0);
    println!("sorted {sorted}");
}
