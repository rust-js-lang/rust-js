//@ library-differs
// A `&mut` to a function made a `&mut dyn Trait`, whose impl gives generic
// code the `&mut T` it writes whole: the write is the caller's (#2748).
trait GetMut<T: ?Sized> {
    fn get_mut(&mut self) -> &mut T;
}

impl<T: ?Sized> GetMut<T> for T {
    fn get_mut(&mut self) -> &mut T {
        self
    }
}

trait Calls {
    fn call(&mut self, x: u32) -> u32;
}

impl<F: FnMut(u32) -> u32> Calls for F {
    fn call(&mut self, x: u32) -> u32 {
        self(x)
    }
}

fn set<T>(r: &mut dyn GetMut<T>, v: T) {
    let r = GetMut::get_mut(r);
    *r = v;
}

fn set_twice<T>(r: &mut dyn GetMut<T>, v: T, w: T) {
    *r.get_mut() = v;
    *r.get_mut() = w;
}

fn call_through(c: &mut dyn Calls) -> u32 {
    c.call(10) + c.call(20)
}

// Generic code's own `&mut G`, read as a value, made a `dyn` of a trait
// that doesn't name its type: no other to write it with, so as before.
fn call_generic<G: FnMut(u32) -> u32>(g: &mut G) -> u32 {
    call_through(g)
}

fn make(k: u32) -> impl FnMut(u32) -> u32 + Clone {
    let mut n = 0;
    move |x| {
        n += 1;
        x + k + n
    }
}

fn hundred(x: u32) -> u32 {
    x + 100
}

fn one(x: u32) -> u32 {
    x + 1
}

struct Holder<F> {
    f: F,
}

fn main() {
    // The issue's program: a closure with state.
    let mut c = make(1);
    set(&mut c, make(100));
    println!("closure: {}", c(0));
    println!("closure again: {}", c(0));

    // Written twice, the last kept.
    let mut c = make(1);
    set_twice(&mut c, make(100), make(1000));
    println!("twice: {}", c(0));

    // A `fn` pointer.
    let mut p: fn(u32) -> u32 = one;
    set(&mut p, hundred);
    println!("pointer: {}", p(0));

    // A field's.
    let mut h = Holder { f: make(1) };
    set(&mut h.f, make(100));
    println!("field: {}", (h.f)(0));

    // Through a reborrow.
    let mut c = make(1);
    let r = &mut c;
    set(r, make(100));
    println!("reborrowed: {}", c(0));

    // Made a `dyn` of a trait that only calls it: its state is the caller's.
    let mut c = make(1);
    println!("called through: {}", call_through(&mut c));
    println!("called after: {}", c(0));
    println!("generic called through: {}", call_generic(&mut c));
    println!("generic called after: {}", c(0));

    // A number's, as before.
    let mut n = 1u32;
    set(&mut n, 7);
    println!("number: {n}");
}
