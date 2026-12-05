//@ native: wasm32
// An iterator whose impl writes its own `all` runs it where `is_sorted_by`
// is called of it, and `is_sorted()` through it, as std's
// `Iterator::is_sorted_by` steps its first item by `next`, then is
// `self.all(check(&mut last, compare))`: called of it or by generic code
// given it, numbers, strings and items with a destructor, its own `all`
// asking the size of what it's given, std's closure, which holds `&mut
// last` and the comparison, natively on wasm32, whose pointers are
// rust-js's; the comparison's captures dropped where that closure is,
// inside the own `all` that drops it or passes it on, before `last`. Of it
// lent by a `&mut`, `by_ref()` or boxed, whose impls write no `all`, std's
// default runs; an iterator that writes `is_sorted_by` too runs that; and
// a `map()` of it, a range, none. An enum JS holds as no object, stepped
// in a place of its own, is lent that place. Of one that writes no `all`, whose type
// needs no drop, the comparison's captures dropped before `last` too, as
// std's default `all` drops `check` (#2738).
struct Counted(u32);

impl Iterator for Counted {
    type Item = u32;

    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(self.0)
    }

    fn all<F: FnMut(u32) -> bool>(&mut self, _f: F) -> bool {
        let (size, drops) = (std::mem::size_of::<F>(), std::mem::needs_drop::<F>());
        println!("own all at {}, of {size} bytes, dropping {drops}", self.0);
        false
    }
}

struct Noisy(u32);

impl Drop for Noisy {
    fn drop(&mut self) {
        println!("drop {}", self.0);
    }
}

struct Down(Vec<u32>);

impl Iterator for Down {
    type Item = Noisy;

    fn next(&mut self) -> Option<Noisy> {
        self.0.pop().map(Noisy)
    }

    fn all<F: FnMut(Noisy) -> bool>(&mut self, mut f: F) -> bool {
        println!("own all of {:?}", self.0);
        while let Some(x) = self.next() {
            let n = x.0;
            let kept = f(x);
            println!("checked {n}: {kept}");
            if !kept {
                return false;
            }
        }
        true
    }
}

struct Popping(Vec<u32>);

impl Iterator for Popping {
    type Item = Noisy;

    fn next(&mut self) -> Option<Noisy> {
        self.0.pop().map(Noisy)
    }
}

struct Passing(Vec<u32>);

impl Iterator for Passing {
    type Item = Noisy;

    fn next(&mut self) -> Option<Noisy> {
        self.0.pop().map(Noisy)
    }

    fn all<F: FnMut(Noisy) -> bool>(&mut self, f: F) -> bool {
        let kept = std::iter::from_fn(|| self.next()).all(f);
        println!("own all passed it on: {kept}");
        kept
    }
}

struct Words(Vec<&'static str>);

impl Iterator for Words {
    type Item = String;

    fn next(&mut self) -> Option<String> {
        self.0.pop().map(String::from)
    }

    fn all<F: FnMut(String) -> bool>(&mut self, mut f: F) -> bool {
        let first = self.0.first().copied().unwrap_or_default();
        println!("own all of {first:?}");
        f(first.to_string())
    }
}

#[derive(Debug)]
enum Light {
    Red,
    Green,
    Done,
}

impl Iterator for Light {
    type Item = u32;

    fn next(&mut self) -> Option<u32> {
        let (now, n) = match *self {
            Light::Red => (Light::Green, 1),
            Light::Green => (Light::Done, 2),
            Light::Done => return None,
        };
        *self = now;
        Some(n)
    }

    fn all<F: FnMut(u32) -> bool>(&mut self, mut f: F) -> bool {
        println!("own all at {self:?}");
        f(0)
    }
}

struct Both(u32);

impl Iterator for Both {
    type Item = u32;

    fn next(&mut self) -> Option<u32> {
        self.0 += 1;
        (self.0 <= 3).then_some(self.0)
    }

    fn all<F: FnMut(u32) -> bool>(&mut self, _f: F) -> bool {
        println!("Both's own all at {}", self.0);
        false
    }

    fn is_sorted_by<F: FnMut(&u32, &u32) -> bool>(self, mut compare: F) -> bool {
        println!("Both's own is_sorted_by at {}", self.0);
        compare(&1, &2)
    }
}

fn sorted_by<I: Iterator<Item = u32>>(it: I) -> bool {
    it.is_sorted_by(|a, b| a <= b)
}

fn sorted<I: Iterator>(it: I) -> bool
where
    I::Item: PartialOrd,
{
    it.is_sorted()
}

fn by_noisy<I: Iterator<Item = Noisy>>(it: I) -> bool {
    it.is_sorted_by(|a, b| a.0 <= b.0)
}

fn by_noisy_with<I: Iterator<Item = Noisy>>(it: I, n: Noisy) -> bool {
    it.is_sorted_by(move |a, b| {
        let n = &n;
        a.0 + n.0 <= b.0 + 8
    })
}

fn main() {
    println!("{}", Counted(0).is_sorted_by(|a, b| a <= b));
    let s = String::from("x");
    println!("{}", Counted(0).is_sorted_by(move |a, b| s.len() as u32 + a <= *b + 1));
    println!("{}", Counted(0).is_sorted());
    println!("{}", sorted_by(Counted(0)));
    println!("{}", sorted(Counted(0)));

    let mut lent = Counted(0);
    println!("{}", sorted_by(&mut lent));
    println!("{}", sorted_by(lent.by_ref()));
    let mut lent = Counted(0);
    println!("{}", (&mut lent).is_sorted_by(|a, b| a <= b));
    println!("{}", lent.by_ref().is_sorted());
    let boxed: Box<dyn Iterator<Item = u32>> = Box::new(Counted(0));
    println!("{}", sorted_by(boxed));
    let boxed: Box<dyn Iterator<Item = u32>> = Box::new(Counted(0));
    println!("{}", boxed.is_sorted_by(|a, b| a <= b));
    println!("{}", sorted_by(Counted(0).map(|x| x)));
    println!("{}", sorted_by(0..3));

    println!("{}", Down(vec![3, 2, 1]).is_sorted_by(|a, b| a.0 <= b.0));
    println!("{}", Down(vec![2, 3, 1]).is_sorted_by(|a, b| a.0 <= b.0));
    println!("{}", by_noisy(Down(vec![1, 4, 2, 0])));
    let n = Noisy(9);
    println!("{}", by_noisy(Down(vec![4, 2, 0]).map(move |x| Noisy(x.0 + n.0 - 9))));
    let n = Noisy(7);
    println!(
        "{}",
        Down(vec![2, 3, 1]).is_sorted_by(move |a, b| {
            let n = &n;
            a.0 + n.0 <= b.0 + 7
        })
    );
    println!("{}", by_noisy_with(Down(vec![2, 3, 1]), Noisy(8)));
    let n = Noisy(6);
    println!(
        "{}",
        Passing(vec![1, 3, 2]).is_sorted_by(move |a, b| {
            let n = &n;
            a.0 + n.0 <= b.0 + 6
        })
    );
    println!("{}", by_noisy_with(Passing(vec![1, 3, 2]), Noisy(8)));
    let n = Noisy(5);
    println!(
        "{}",
        Popping(vec![1, 3, 2]).is_sorted_by(move |a, b| {
            let n = &n;
            a.0 + n.0 <= b.0 + 5
        })
    );
    println!("{}", by_noisy_with(Popping(vec![1, 3, 2]), Noisy(8)));

    println!("{}", Words(vec!["c", "b", "a"]).is_sorted());
    println!("{}", sorted(Words(vec!["b", "c", "a"])));

    println!("{}", Light::Red.is_sorted_by(|a, b| a <= b));
    println!("{}", Light::Red.is_sorted());
    println!("{}", sorted_by(Light::Red));
    let light = Light::Green;
    println!("{}", light.is_sorted_by(|a, b| a >= b));

    println!("{}", Both(0).is_sorted());
    println!("{}", Both(0).is_sorted_by(|a, b| a >= b));
    println!("{}", sorted(Both(0)));
    println!("{}", sorted_by(Both(0)));
    println!("{}", Both(0).all(|x| x > 0));
}
