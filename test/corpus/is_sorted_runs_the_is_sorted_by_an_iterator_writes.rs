//@ native: wasm32
//@ library-differs
// An iterator whose impl writes its own `is_sorted_by` runs it where
// `is_sorted()` is called of it, as std's `Iterator::is_sorted` is
// `self.is_sorted_by(|a, b| a <= b)`: called of it, of it lent by a
// `&mut` or boxed, whose impls write none, or by generic code given it,
// the items numbers or strings, the comparison its items' `<=`, std's
// closure, of no size and nothing to drop, as its own `is_sorted_by` asks
// of what it's given, natively on wasm32, whose pointers are rust-js's. Its `is_sorted_by_key` is std's
// `self.map(f).is_sorted()`, a `Map`'s, which runs none of its own; nor
// does one that writes none (#2653).
struct Counted(u32);

impl Iterator for Counted {
    type Item = u32;

    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(self.0)
    }

    fn is_sorted_by<F: FnMut(&u32, &u32) -> bool>(self, mut compare: F) -> bool {
        let (size, drops) = (std::mem::size_of::<F>(), std::mem::needs_drop::<F>());
        println!("own is_sorted_by from {}, its comparison of {size} bytes, dropping {drops}", self.0);
        compare(&2, &1) || compare(&1, &1)
    }
}

struct Words(Vec<String>);

impl Iterator for Words {
    type Item = String;

    fn next(&mut self) -> Option<String> {
        self.0.pop()
    }

    fn is_sorted_by<F: FnMut(&String, &String) -> bool>(mut self, mut compare: F) -> bool {
        let last = self.0.pop().unwrap_or_default();
        let first = self.0.first().cloned().unwrap_or_default();
        println!("own is_sorted_by of {last:?} and {first:?}");
        compare(&last, &first)
    }
}

struct Plain(u32);

impl Iterator for Plain {
    type Item = u32;

    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(4 - self.0)
    }
}

fn sorted<I: Iterator>(it: I) -> bool
where
    I::Item: PartialOrd,
{
    it.is_sorted()
}

fn sorted_by_key<I: Iterator<Item = u32>>(it: I) -> bool {
    it.is_sorted_by_key(|x| x % 2)
}

fn main() {
    println!("{}", Counted(0).is_sorted());
    println!("{}", sorted(Counted(0)));
    let mut lent = Counted(1);
    println!("{}", (&mut lent).is_sorted());
    println!("{}", lent.by_ref().is_sorted());
    let k = 1u64;
    println!("{}", Counted(0).is_sorted_by(move |a, b| u64::from(*a) < u64::from(*b) + k));
    println!("{}", Counted(0).is_sorted_by_key(|x| x * 2));
    println!("{}", sorted_by_key(Counted(0)));
    let words = || Words(vec!["b".to_string(), "c".to_string(), "a".to_string()]);
    println!("{}", words().is_sorted());
    println!("{}", sorted(words()));
    println!("{}", words().is_sorted_by_key(|w| w.len()));
    println!("{}", Plain(0).is_sorted());
    println!("{}", sorted(Plain(0)));
    let boxed: Box<dyn Iterator<Item = u32>> = Box::new(Counted(0));
    println!("{}", boxed.is_sorted());
}
