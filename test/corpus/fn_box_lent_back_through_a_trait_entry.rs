//@ library-differs
// A `&mut` to a `&mut Box<dyn FnMut>` given to generic code through a
// trait whose entry gives back a `&mut F` of a function-bound `F`, a `&mut
// dyn Lend<F>` or a `&mut impl Lend<F>`, whose blanket impl gives `self`
// back: generic code calls what the `&mut` it's given back refers to, as
// std's `impl FnMut for &mut F` calls it, not the place that holds the box
// (#2706). Of a `dyn` and of a bound, a type parameter's and an `impl
// Trait`'s; a plain closure, a box and a function; a `&F` of an `Fn`; a
// `FnMut` with state, seen after; the box replaced between loans, and by an
// entry that writes through the `&mut` it holds, which the next loan sees;
// an impl of its own whose entry gives back its field; a trait's provided
// method; a trait's generic method's own bound, called through a
// dictionary; and generic code that gives the `dyn` on.

trait Lend<T: ?Sized> {
    fn lend(&mut self) -> &mut T;
}

impl<T: ?Sized> Lend<T> for T {
    fn lend(&mut self) -> &mut T {
        self
    }
}

fn call<F: FnMut(u32) -> u32>(f: &mut dyn Lend<F>) -> u32 {
    let f = f.lend();
    f(1) + f(2)
}

fn call_impl<F: FnMut(u32) -> u32>(f: &mut impl Lend<F>) -> u32 {
    let f = f.lend();
    f(3) + f(4)
}

fn call_bound<F: FnMut(u32) -> u32, G: Lend<F>>(g: &mut G) -> u32 {
    g.lend()(5) * 2
}

// Gives the `dyn` on to generic code of its own.
fn given_on<F: FnMut(u32) -> u32>(f: &mut dyn Lend<F>) -> u32 {
    call(f) + f.lend()(10)
}

// A shared `&F` of an `Fn`.
trait Show<T: ?Sized> {
    fn show(&self) -> &T;
}

impl<T: ?Sized> Show<T> for T {
    fn show(&self) -> &T {
        self
    }
}

fn shown<F: Fn(u32) -> u32>(f: &dyn Show<F>) -> u32 {
    f.show()(7)
}

// An entry that writes through the `&mut` it holds, replacing the box,
// and one that gives back its field, through the trait's provided method.
trait Rearm<T: ?Sized> {
    fn lent(&mut self) -> &mut T;
    fn rearm(&mut self);
    fn twice(&mut self) -> u32 {
        7
    }
    fn lent_again(&mut self) -> &mut T {
        self.lent()
    }
}

struct Holder<'a> {
    held: &'a mut Box<dyn FnMut(u32) -> u32>,
    rearmed: u32,
}

impl<'a> Rearm<&'a mut Box<dyn FnMut(u32) -> u32>> for Holder<'a> {
    fn lent(&mut self) -> &mut &'a mut Box<dyn FnMut(u32) -> u32> {
        &mut self.held
    }

    fn rearm(&mut self) {
        self.rearmed += 1;
        let by = self.rearmed;
        *self.held = Box::new(move |x| x + 100 * by);
    }
}

fn rearmed<F: FnMut(u32) -> u32>(f: &mut dyn Rearm<F>) -> u32 {
    let before = f.lent()(1);
    f.rearm();
    let after = f.lent()(1);
    f.rearm();
    before + after + f.lent()(2) + f.twice() + f.lent_again()(3)
}

// A trait's generic method of its own bound, called through a dictionary.
trait Runner {
    fn run<F: FnMut(u32) -> u32, G: Lend<F>>(&self, g: &mut G) -> u32;
}

struct Base(u32);

impl Runner for Base {
    fn run<F: FnMut(u32) -> u32, G: Lend<F>>(&self, g: &mut G) -> u32 {
        g.lend()(self.0) + 1
    }
}

fn drive<R: Runner>(runner: &R, lent: &mut &mut Box<dyn FnMut(u32) -> u32>) -> u32 {
    runner.run(lent)
}

fn tenfold(x: u32) -> u32 {
    x * 10
}

fn main() {
    // The issue's rows.
    let mut closure = |x: u32| x + 1;
    println!("closure {}", call(&mut closure));
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    println!("boxed {}", call(&mut boxed));
    let mut lent = &mut boxed;
    println!("lent {}", call(&mut lent));

    // An `impl Trait`'s and a type parameter's bound.
    println!("lent impl {}", call_impl(&mut lent));
    println!("lent bound {}", call_bound(&mut lent));
    println!("closure impl {}", call_impl(&mut closure));
    let mut function = tenfold;
    println!("function {}", call(&mut function));
    println!("given on {}", given_on(&mut lent));
    println!("run {}", Base(6).run(&mut lent));
    println!("driven {}", drive(&Base(7), &mut lent));

    // A `&F` of an `Fn`, a box's and one lent.
    let shared: Box<dyn Fn(u32) -> u32> = Box::new(|x| x + 100);
    println!("shared {}", shown(&shared));
    let lent_shared = &shared;
    println!("lent shared {}", shown(&lent_shared));

    // A `FnMut` with state, seen by each call and after.
    let mut calls = Vec::new();
    {
        let mut counting: Box<dyn FnMut(u32) -> u32 + '_> = Box::new(|x| {
            calls.push(x);
            x + calls.len() as u32
        });
        let mut lent_counting = &mut counting;
        println!("counting {}", call(&mut lent_counting));
        println!("counting impl {}", call_impl(&mut lent_counting));
        println!("counting after {}", lent_counting(0));
    }
    println!("calls {calls:?}");

    // The box replaced between loans, and through the `&mut` lent.
    boxed = Box::new(|x| x + 1000);
    let mut lent = &mut boxed;
    println!("replaced {}", call(&mut lent));
    *lent = Box::new(|x| x * x);
    println!("through {}", call(&mut lent));
    println!("after {}", boxed(9));

    // An entry that replaces the box through the `&mut` its impl holds,
    // which the next loan sees, and the caller after.
    let mut holder = Holder { held: &mut boxed, rearmed: 0 };
    println!("rearmed {}", rearmed(&mut holder));
    println!("rearmed after {}", (holder.held)(3));
    println!("boxed after {}", boxed(3));
}
