//@ library-differs
// A function in a box lent by a `&mut`, `call_twice(&mut boxed)` of a `let
// mut boxed: Box<dyn FnMut(u32) -> u32>`, given to the crate's generic code
// that declares `f: &mut F` of an `F: FnMut(..)`: what the `&mut` refers
// to is called, as std's `impl FnMut for &mut F` calls it, not the place
// that holds the box (#2698). Of `&mut F` and `&F`; a generic that calls
// `f` and gives it on, to std's code and to another generic, by `&mut` and
// by value; a method's and a trait's generic method's, on its impl and
// through a dictionary; a `FnMut` with state, seen after; a `&mut` to a
// box given on, one to a `&mut dyn FnMut` and one to a `&mut` to a box; the
// box replaced between loans and through a `&mut`, and by a trait's method
// through a `T` no function trait bounds, which stays the place; a plain
// closure and a function.

fn call_twice<F: FnMut(u32) -> u32>(f: &mut F) -> u32 {
    f(1) + f(2)
}

fn call_shared<F: Fn(u32) -> u32>(f: &F) -> u32 {
    f(3) * 2
}

fn by_value<G: FnMut(u32) -> u32>(mut g: G) -> u32 {
    g(5)
}

// Calls `f`, then gives it on: to another generic by `&mut`, to one by
// value, and to std's own code, then calls it again.
fn calls_and_gives_on<F: FnMut(u32) -> u32>(f: &mut F) -> u32 {
    let first = f(10);
    let twice = call_twice(f);
    let valued = by_value(&mut *f);
    let mapped: u32 = (0..3).map(&mut *f).sum();
    let last = f(20);
    first + twice + valued + mapped + last
}

fn counts_where<P: FnMut(&u32) -> bool>(p: &mut P) -> usize {
    let found = (0..6).filter(&mut *p).count();
    found + usize::from(p(&100))
}

struct Runner {
    base: u32,
}

impl Runner {
    fn run<F: FnMut(u32) -> u32>(&self, f: &mut F) -> u32 {
        f(self.base) + self.base
    }
}

// A trait's generic method, called on its impl and through a type
// parameter's dictionary.
trait Visit {
    fn visit<F: FnMut(u32) -> u32>(&self, f: &mut F) -> u32;
}

struct Pair(u32, u32);

impl Visit for Pair {
    fn visit<F: FnMut(u32) -> u32>(&self, f: &mut F) -> u32 {
        f(self.0) * f(self.1)
    }
}

fn drive<V: Visit>(visitor: &V, f: &mut Box<dyn FnMut(u32) -> u32>) -> u32 {
    visitor.visit(f)
}

// Given for a `T` no function trait bounds, a `&mut` to a box stays the
// place, which a write through replaces the box in.
trait Rearm {
    fn rearm(&mut self);
}

impl Rearm for Box<dyn FnMut(u32) -> u32> {
    fn rearm(&mut self) {
        *self = Box::new(|x| x + 7);
    }
}

fn rearmed<T: Rearm>(slot: &mut T) {
    slot.rearm();
}

fn give_on(lent: &mut Box<dyn FnMut(u32) -> u32>) -> u32 {
    call_twice(lent)
}

fn tenfold(x: u32) -> u32 {
    x * 10
}

fn main() {
    // The issue's rows.
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    println!("boxed {}", call_twice(&mut boxed));
    let mut closure = |x: u32| x + 1;
    println!("closure {}", call_twice(&mut closure));
    let mut function = tenfold;
    println!("function {}", call_twice(&mut function));

    // `&F` of a boxed `Fn`; `&mut F` of a `&mut dyn FnMut` and of a
    // `&mut` to a box.
    let shared: Box<dyn Fn(u32) -> u32> = Box::new(|x| x + 100);
    println!("shared {}", call_shared(&shared));
    let mut add = |x: u32| x + 2;
    let mut lent_dyn: &mut dyn FnMut(u32) -> u32 = &mut add;
    println!("lent dyn {}", call_twice(&mut lent_dyn));
    let mut lent_box = &mut boxed;
    println!("lent box {}", call_twice(&mut lent_box));

    // A trait's generic method.
    println!("visit {}", Pair(2, 3).visit(&mut boxed));
    println!("driven {}", drive(&Pair(4, 5), &mut boxed));

    // A `FnMut` with state, seen by each call and after.
    let mut calls = Vec::new();
    {
        let mut counting: Box<dyn FnMut(u32) -> u32 + '_> = Box::new(|x| {
            calls.push(x);
            x + calls.len() as u32
        });
        println!("counting {}", call_twice(&mut counting));
        println!("given on {}", calls_and_gives_on(&mut counting));
        println!("method {}", Runner { base: 7 }.run(&mut counting));
    }
    println!("calls {calls:?}");

    // A predicate given on to std's `filter`, then called.
    let mut seen = 0;
    let mut odd: Box<dyn FnMut(&u32) -> bool + '_> = Box::new(|x| {
        seen += 1;
        x % 2 == 1
    });
    println!("odd {}", counts_where(&mut odd));
    drop(odd);
    println!("seen {seen}");

    // A `&mut` to a box given on, and the box replaced between loans and
    // through a `&mut`.
    println!("given on {}", give_on(&mut boxed));
    boxed = Box::new(|x| x + 1000);
    println!("replaced {}", call_twice(&mut boxed));
    let through = &mut boxed;
    *through = Box::new(|x| x * x);
    println!("through {}", call_twice(through));
    println!("after {}", boxed(9));
    rearmed(&mut boxed);
    println!("rearmed {}", boxed(1));
    println!("rearmed called {}", call_twice(&mut boxed));
}
