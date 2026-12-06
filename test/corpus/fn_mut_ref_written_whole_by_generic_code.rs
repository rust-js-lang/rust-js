// A `&mut` to a function given where generic code has a box of its
// unbound type parameter, `&mut T` or a generic struct's `&mut F` field,
// which it writes whole, `*r = v`: a box of the caller's place, copied
// back once the call returns as a number's is, or a handle on the place
// where it's kept, so the caller's variable holds the new function (#2743).
// Before, the box was an in-place cell of the function, `$cellOf(c)`, whose
// write changed nothing: `1` where Rust prints `100`. A closure, a function
// item, a `fn` pointer and a parameter; written, only read, swapped and
// replaced, conditionally, in a loop and through two generic layers;
// generic code's own `&mut F` given on with no other of its type, which
// can't write it, and a `&mut dyn FnMut`; a closure with state called
// after; a generic struct's field made and set again; a tuple's part and
// an array's item; and a number's, a `String`'s and a `Box<dyn FnMut>`'s
// `&mut` beside them.

use std::mem;

struct Holder<'a, F> {
    f: &'a mut F,
}

fn set<T>(r: &mut T, v: T) {
    *r = v;
}

fn set_held<F>(h: Holder<'_, F>, g: F) {
    *h.f = g;
}

fn set_through<F>(h: &mut Holder<'_, F>, g: F) {
    *h.f = g;
}

fn get<T: Clone>(r: &mut T) -> T {
    r.clone()
}

fn swap_in<T>(a: &mut T, b: &mut T) {
    mem::swap(a, b);
}

fn replace_in<T>(r: &mut T, v: T) -> T {
    mem::replace(r, v)
}

fn set_on<T>(r: &mut T, v: T) {
    set(r, v);
}

fn set_if<T>(r: &mut T, v: T, yes: bool) {
    if yes {
        *r = v;
    }
}

fn keep<T>(r: &mut T) -> &mut T {
    r
}

fn touch<T>(_r: &mut T) {}

fn peek<T: ?Sized>(_r: &mut T, _other: &T) {}

fn touched<F: FnMut(u32) -> u32>(f: &mut F) -> u32 {
    touch(f);
    f(1)
}

fn make(k: u32) -> impl FnMut(u32) -> u32 + Clone {
    let mut n = 0;
    move |x| {
        n += 1;
        x + k + n
    }
}

fn one(x: u32) -> u32 {
    x + 1
}

fn hundred(x: u32) -> u32 {
    x + 100
}

fn rebound<F: FnMut(u32) -> u32>(mut f: F, g: F) -> u32 {
    let a = f(0);
    set(&mut f, g);
    a + f(0)
}

fn main() {
    // The issue's three programs.
    let mut c = make(1);
    set(&mut c, make(100));
    println!("closure: {}", c(0));
    let mut c = make(1);
    set_held(Holder { f: &mut c }, make(100));
    println!("field: {}", c(0));
    let mut p: fn(u32) -> u32 = one;
    set_through(&mut Holder { f: &mut p }, hundred);
    println!("fn pointer field: {}", p(0));

    // A closure with state, called before and after, twice.
    let mut c = make(1);
    println!("before: {}", c(0));
    set(&mut c, make(100));
    println!("after: {} {}", c(0), c(0));

    // A `fn` pointer, a function item, and an `impl FnMut` parameter.
    let mut p: fn(u32) -> u32 = one;
    set(&mut p, hundred);
    println!("fn pointer: {}", p(0));
    let mut item = one;
    set(&mut item, one);
    println!("fn item: {}", item(0));
    println!("parameter: {}", rebound(make(5), make(50)));

    // Only read, swapped and replaced.
    let mut g = make(1);
    let mut h = get(&mut g);
    println!("read: {} {}", g(0), h(0));
    let mut a = make(1);
    let mut b = make(1000);
    swap_in(&mut a, &mut b);
    println!("swapped: {} {}", a(0), b(0));
    let mut r = make(1);
    let mut old = replace_in(&mut r, make(50));
    println!("replaced: {} {}", r(0), old(0));

    // Through two generic layers, conditionally and in a loop.
    let mut t = make(1);
    set_on(&mut t, make(7));
    println!("two layers: {}", t(0));
    let mut q = make(1);
    set_if(&mut q, make(9), false);
    println!("unset: {}", q(0));
    set_if(&mut q, make(9), true);
    println!("set: {}", q(0));
    let mut l = make(1);
    for k in 0..3 {
        set(&mut l, make(k * 10));
        println!("loop {k}: {}", l(0));
    }

    // Kept, given back, and called.
    let mut k = make(1);
    println!("kept: {}", keep(&mut k)(5));
    println!("after kept: {}", k(0));
    // Generic code's own `&mut F`, read as a value, given to generic code
    // with no other of its type, which can't write it whole.
    let mut u = make(7);
    println!("touched: {} {}", touched(&mut u), u(0));
    // A `&mut dyn FnMut`, which no write replaces whole, given beside
    // another `dyn FnMut`.
    let mut c3 = make(3);
    let c4 = make(4);
    let lent: &mut dyn FnMut(u32) -> u32 = &mut c3;
    peek(lent, &c4);
    println!("dyn: {}", lent(0));

    // A generic struct's field set again.
    let mut c1 = make(1);
    let mut c2 = make(2);
    let mut held = Holder { f: &mut c1 };
    held.f = &mut c2;
    set_held(held, make(300));
    println!("field set again: {} {}", c1(0), c2(0));

    // A tuple's part and an array's item.
    let mut s = (make(1), 9);
    set(&mut s.0, make(60));
    println!("tuple: {} {}", (s.0)(0), s.1);
    let mut items = [make(1), make(2)];
    let i = 1;
    set(&mut items[i], make(70));
    println!("array: {} {}", (items[0])(0), (items[1])(0));

    // A number's, a `String`'s and a `Box<dyn FnMut>`'s, as before.
    let mut n = 1u32;
    set(&mut n, 100);
    let mut text = String::from("a");
    set(&mut text, String::from("b"));
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x + 1);
    set(&mut boxed, Box::new(|x| x + 100));
    let mut m = 2u32;
    set_held(Holder { f: &mut m }, 200);
    println!("others: {n} {text} {} {m}", boxed(0));
}
