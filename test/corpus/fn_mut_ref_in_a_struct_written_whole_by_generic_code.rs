// A `&mut` to a function in a struct's field held as generic code's box,
// given to generic code that may write it whole: one with a place is a
// handle on it, so the write is the caller's; one read as a value, given
// no other of its type, is only called, and runs as before (#2745).

struct Holder<'a, F> {
    f: &'a mut F,
}

impl<F: FnMut(u32) -> u32> Holder<'_, F> {
    fn call(&mut self, x: u32) -> u32 {
        (self.f)(x)
    }
}

fn set_held<F>(h: Holder<'_, F>, g: F) {
    *h.f = g;
}

fn call_held<F: FnMut(u32) -> u32>(mut h: Holder<'_, F>, x: u32) -> u32 {
    h.call(x) + h.call(x)
}

// Generic code's own `&mut G`, read as a value, in a struct only called.
fn outer_calls<G: FnMut(u32) -> u32>(g: &mut G) -> u32 {
    let h = Holder { f: g };
    call_held(h, 10)
}

// Its own `G`, a place, written whole through the struct.
fn outer_owns<G: FnMut(u32) -> u32>(mut g: G, other: G) -> u32 {
    set_held(Holder { f: &mut g }, other);
    g(0)
}

fn make(k: u32) -> impl FnMut(u32) -> u32 {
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

fn main() {
    let mut c = make(1);
    set_held(Holder { f: &mut c }, make(100));
    println!("closure: {}", c(0));
    println!("closure again: {}", c(0));

    let mut p: fn(u32) -> u32 = one;
    let h = Holder { f: &mut p };
    set_held(h, hundred);
    println!("pointer: {}", p(0));

    let mut d = make(5);
    println!("called: {}", outer_calls(&mut d));
    println!("called after: {}", d(0));

    println!("owned: {}", outer_owns(make(1), make(1000)));
}
