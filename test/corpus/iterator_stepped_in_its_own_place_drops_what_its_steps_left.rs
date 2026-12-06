// An iterator JS holds as no object, a fieldless enum's string, whose
// impl has a `Drop`, stepped in a place of its own, `{ value: x }`, as its
// `&mut self` steps take a cell (#2255), drops what its steps left there,
// as native Rust drops the value it moved into the call, never the value
// it was made of before it was stepped, nor the place itself (#2741):
// each by-value consumer std's code drops after the call, called of a
// temporary and of a variable; each consumer that closes it, its items
// with a destructor; each adapter std compiles that holds it; a `Box<dyn
// Iterator>` that owns it; generic code given it as an iterator, and
// holding it as its own type, its drop run as a panic unwinds; one whose
// own `all` std's `is_sorted` runs past its first item, called of it and by
// generic code; and `extend`, which steps it in its place too.
use std::panic::{AssertUnwindSafe, catch_unwind};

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
}

impl Drop for Light {
    fn drop(&mut self) {
        println!("  drop {self:?}");
    }
}

struct Noisy(u32);

impl Drop for Noisy {
    fn drop(&mut self) {
        println!("  drop noisy {}", self.0);
    }
}

// Its items with a destructor: a consumer closes it.
#[derive(Debug)]
enum Tide {
    High,
    Low,
    Out,
}

impl Iterator for Tide {
    type Item = Noisy;
    fn next(&mut self) -> Option<Noisy> {
        let (now, n) = match *self {
            Tide::High => (Tide::Low, 1),
            Tide::Low => (Tide::Out, 2),
            Tide::Out => return None,
        };
        *self = now;
        Some(Noisy(n))
    }
}

impl Drop for Tide {
    fn drop(&mut self) {
        println!("  drop {self:?}");
    }
}

// Its own `all`, which std's `is_sorted` runs past its first item (#2738).
#[derive(Debug)]
enum Beam {
    On,
    Dim,
    Off,
}

impl Iterator for Beam {
    type Item = u32;
    fn next(&mut self) -> Option<u32> {
        let (now, n) = match *self {
            Beam::On => (Beam::Dim, 1),
            Beam::Dim => (Beam::Off, 2),
            Beam::Off => return None,
        };
        *self = now;
        Some(n)
    }
    fn all<F: FnMut(u32) -> bool>(&mut self, mut f: F) -> bool {
        println!("  own all at {self:?}");
        while let Some(x) = self.next() {
            if !f(x) {
                return false;
            }
        }
        true
    }
}

impl Drop for Beam {
    fn drop(&mut self) {
        println!("  drop {self:?}");
    }
}

fn sorted<I: Iterator<Item = u32>>(it: I) -> bool {
    it.is_sorted()
}

fn count<I: Iterator>(it: I) -> usize {
    it.count()
}

fn last<I: Iterator>(it: I) -> Option<I::Item> {
    it.last()
}

fn looped<I: Iterator<Item = u32>>(it: I) -> u32 {
    let mut sum = 0;
    for x in it {
        sum += x;
    }
    sum
}

// Generic code holding it as its own type, stepped by its dictionary, a
// panic part-way dropping it as it unwinds.
fn stepped_then_panics<I: Iterator<Item = u32>>(mut it: I) -> I {
    let first = it.next();
    if first == Some(1) {
        panic!("stepped once");
    }
    it
}

fn caught(f: impl FnOnce()) {
    let r = catch_unwind(AssertUnwindSafe(f));
    println!("  panicked {}", r.is_err());
}

fn main() {
    println!("count {}", Light::Red.count());
    println!("last {:?}", Light::Red.last());
    println!("fold {}", Light::Red.fold(0, |a, b| a + b));
    Light::Red.for_each(|x| println!("  each {x}"));
    println!("max {:?}", Light::Red.max());
    println!("min {:?}", Light::Red.min());
    println!("sum {}", Light::Red.sum::<u32>());
    println!("product {}", Light::Red.product::<u32>());
    println!("collect {:?}", Light::Red.collect::<Vec<_>>());
    println!("partition {:?}", Light::Red.partition::<Vec<_>, _>(|&x| x == 1));
    println!("reduce {:?}", Light::Red.reduce(|a, b| a + b));
    println!("max_by_key {:?}", Light::Red.max_by_key(|&x| x));
    println!("min_by {:?}", Light::Red.min_by(|a, b| a.cmp(b)));
    println!("is_sorted {}", Light::Red.is_sorted());
    println!("is_sorted_by {}", Light::Red.is_sorted_by(|a, b| a <= b));
    println!("is_sorted_by_key {}", Light::Red.is_sorted_by_key(|x| x * 2));
    println!("eq {}", Light::Red.eq(1..3));
    println!("into_iter {}", Light::Red.into_iter().count());
    println!("from_iter {:?}", Vec::from_iter(Light::Red));
    let light = Light::Red;
    println!("a variable's count {}", light.count());
    let light = Light::Green;
    println!("a variable's last {:?}", light.last());

    println!("items: count {}", Tide::High.count());
    println!("items: last {:?}", Tide::High.last().map(|n| n.0));
    Tide::High.for_each(|n| println!("  each noisy {}", n.0));
    println!("items: collect {}", Tide::High.collect::<Vec<_>>().len());

    println!("take {}", Light::Red.take(5).count());
    println!("skip {}", Light::Red.skip(1).count());
    println!("enumerate {}", Light::Red.enumerate().count());
    println!("filter {}", Light::Red.filter(|&x| x > 0).count());
    println!("map {}", Light::Red.map(|x| x * 2).count());
    println!("zip {}", Light::Red.zip(0..5).count());
    println!("chain {}", Light::Red.chain(7..8).count());
    println!("peekable {:?}", Light::Red.peekable().last());
    println!("step_by {}", Light::Red.step_by(2).count());
    println!("take_while {}", Light::Red.take_while(|&x| x < 9).count());

    let boxed: Box<dyn Iterator<Item = u32>> = Box::new(Light::Red);
    println!("a box's count {}", boxed.count());

    println!("generic count {}", count(Light::Red));
    println!("generic last {:?}", last(Light::Red));
    println!("generic loop {}", looped(Light::Red));
    println!("generic items' count {}", count(Tide::High));
    let kept = stepped_then_panics(Light::Green);
    println!("generic kept {kept:?}");
    drop(kept);
    caught(|| {
        stepped_then_panics(Light::Red);
    });

    println!("own all: is_sorted {}", Beam::On.is_sorted());
    println!("own all: generic is_sorted {}", sorted(Beam::On));

    let mut all = vec![9];
    all.extend(Light::Red);
    println!("extend {all:?}");
    println!("end");
}
