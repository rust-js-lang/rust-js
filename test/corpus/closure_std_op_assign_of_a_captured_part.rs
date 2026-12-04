// A closure's std `op=` of a part it captures alone, `|| p.0 -= Wrapping(2)`
// (edition 2021's precise captures), writes the part, through the `&mut`
// it took, where JS gave the closure's variable for it another value and
// the part kept what it was (#2712). Each `op=` of a `Wrapping` and a
// `Saturating`; a tuple's field, a struct's, a nested one's, an array's
// item; a `move` closure's own; a closure called twice, given to generic
// code, to a `&mut dyn FnMut` and to std's `for_each`; one in a closure,
// of a part and of a variable whole; what a reference refers to, `*r`, of
// a variable, a parameter, a `move` closure's and a struct's field; a
// copy taken before and after; a variable whole, which the closure
// shares; a `&mut` the program holds, given on; a number's `+=` beside it,
// and a whole assignment of the part.
use std::num::{Saturating, Wrapping};
use std::ops::MulAssign;
use std::time::Duration;

#[derive(Clone, Copy, Debug)]
struct C {
    w: Wrapping<u8>,
    n: u8,
}

#[derive(Clone, Copy, Debug)]
struct Ops {
    w: Wrapping<u8>,
    s: Saturating<i8>,
}

#[derive(Clone, Copy, Debug)]
struct Inner {
    w: Wrapping<u16>,
}

#[derive(Clone, Copy, Debug)]
struct Outer {
    inner: Inner,
    tag: char,
}

#[derive(Clone, Copy, Debug)]
struct Big {
    w: Wrapping<u64>,
}

#[derive(Clone, Copy, Debug)]
struct Timed {
    d: Duration,
    runs: u32,
}

#[derive(Debug)]
struct Lent<'a> {
    w: &'a mut Wrapping<u8>,
}

fn twice<F: FnMut()>(mut f: F) {
    f();
    f();
}

fn by_ref(f: &mut dyn FnMut()) {
    f();
}

fn through(c: &mut C) {
    let mut bump = || c.w += Wrapping(200);
    bump();
    bump();
}

fn referred(w: &mut Wrapping<u8>) {
    let mut bump = || *w += Wrapping(1);
    bump();
}

fn main() {
    // The issue's.
    let mut p = (Wrapping(1u8), 2u8);
    let mut part = || p.0 -= Wrapping(2);
    part();
    println!("part {:?}", p);

    // A struct's field, a copy taken before and after; a plain number's
    // `+=` in the same closure.
    let mut c = C { w: Wrapping(250), n: 1 };
    let before = c;
    let mut field = || {
        c.w *= Wrapping(3);
        c.n += 1;
    };
    field();
    field();
    let after = c;
    c.w += Wrapping(1);
    println!("field {:?} {:?} {:?} {:?}", before, after, c, c.w);

    // Each `op=` of a `Wrapping` and a `Saturating`.
    let mut o = Ops {
        w: Wrapping(200),
        s: Saturating(100),
    };
    let copied = o;
    let mut ops = || {
        o.w += Wrapping(100);
        o.w -= Wrapping(250);
        o.w *= Wrapping(7);
        o.w /= Wrapping(3);
        o.w %= Wrapping(50);
        o.w <<= 3;
        o.w >>= 1;
        o.w &= Wrapping(0xf6);
        o.w |= Wrapping(0x81);
        o.w ^= Wrapping(0x3c);
        o.w += &Wrapping(9);
        o.s += Saturating(100);
        o.s -= Saturating(50);
        o.s *= Saturating(-3);
        o.s /= Saturating(2);
        o.s %= Saturating(7);
        o.s |= Saturating(8);
        o.s &= Saturating(-2);
        o.s ^= Saturating(5);
    };
    ops();
    println!("ops {:?} {:?}", copied, o);

    // A tuple's `Saturating`.
    let mut t = (Saturating(120i8), 'x');
    let mut sat = || t.0 += Saturating(10);
    sat();
    println!("saturating {:?}", t);

    // A nested field, copies of the whole and of the part.
    let mut outer = Outer {
        inner: Inner { w: Wrapping(65535) },
        tag: 'n',
    };
    let whole = outer;
    let inner = outer.inner;
    let mut nested = || outer.inner.w += Wrapping(2);
    nested();
    println!("nested {:?} {:?} {:?} {}", whole, inner, outer, outer.tag);

    // An array's item: the closure captures the whole array.
    let mut a = [Wrapping(1u8), Wrapping(2), Wrapping(3)];
    let kept = a;
    let i = 2;
    let mut item = || {
        a[1] -= Wrapping(5);
        a[i] *= Wrapping(100);
    };
    item();
    println!("item {:?} {:?}", kept, a);

    // A `move` closure's own copy: the original keeps what it was, the
    // closure's grows each call.
    let mut m = (Wrapping(10u8), 0u8);
    let mut moved = move || {
        m.0 += Wrapping(100);
        m.1 += 1;
        m
    };
    let first = moved();
    let second = moved();
    println!("move {:?} {:?} {:?}", first, second, m);

    // Given to generic code, to a `&mut dyn FnMut`, and to std's `for_each`.
    let mut g = (5u8, Wrapping(0u8));
    twice(|| g.1 -= Wrapping(3));
    by_ref(&mut || g.1 += Wrapping(1));
    (0..4).for_each(|k| g.1 ^= Wrapping(k));
    println!("given {:?}", g);

    // Through a `&mut` the function's given.
    let mut given = C { w: Wrapping(7), n: 0 };
    through(&mut given);
    println!("through {:?}", given);

    // A `Wrapping<u64>`.
    let mut big = Big {
        w: Wrapping(u64::MAX - 1),
    };
    let old = big;
    let mut grow = || big.w += Wrapping(5);
    grow();
    println!("big {:?} {:?}", old, big);

    // A `Duration` field.
    let mut timed = Timed {
        d: Duration::from_millis(1500),
        runs: 0,
    };
    let start = timed;
    let mut tick = || {
        timed.d += Duration::from_millis(250);
        timed.d -= Duration::from_millis(100);
        timed.runs += 1;
    };
    tick();
    tick();
    println!("duration {:?} {:?}", start, timed);

    // A closure in a closure.
    let mut deep = (Wrapping(9u8), 1u8);
    let mut outer_call = || {
        let mut inner_call = || deep.0 *= Wrapping(30);
        inner_call();
    };
    outer_call();
    println!("deep {:?}", deep);

    // A variable whole, which the closure shares: rebound, its copy kept.
    let mut whole_var = Wrapping(250u8);
    let kept_var = whole_var;
    let mut add = || whole_var += Wrapping(10);
    add();
    println!("whole {} {}", kept_var, whole_var);

    // A `&mut` the program holds, given on by a call written out.
    let mut held = (Wrapping(2u8), 1u8);
    let held_copy = held;
    let q = &mut held.0;
    MulAssign::mul_assign(q, Wrapping(10));
    println!("held {:?} {:?}", held_copy, held);

    // A variable whole, in a closure in a closure.
    let mut v = Wrapping(1u8);
    let first_v = v;
    let mut outer_add = || {
        let mut inner_add = || v += Wrapping(7);
        inner_add();
        inner_add();
    };
    outer_add();
    println!("deep whole {} {}", first_v, v);

    // What a reference refers to: a variable's, a parameter's, a `move`
    // closure's.
    let mut x = Wrapping(3u8);
    let r = &mut x;
    let mut deref = || *r += Wrapping(1);
    deref();
    println!("deref {}", x);
    let mut y = Wrapping(9u8);
    referred(&mut y);
    let r2 = &mut y;
    let mut moved_ref = move || *r2 *= Wrapping(2);
    moved_ref();
    println!("referred {}", y);

    // A `move` closure's part of a part, its own.
    let mut own = Outer {
        inner: Inner { w: Wrapping(200) },
        tag: 'o',
    };
    let mut owned = move || {
        own.inner.w += Wrapping(100);
        own.inner
    };
    let once = owned();
    let twice_over = owned();
    own.tag = 'p';
    println!("owned {:?} {:?} {:?} {}", once, twice_over, own, own.tag);

    // A `&mut` kept in a struct's field, written through.
    let mut w = Wrapping(250u8);
    let lent = Lent { w: &mut w };
    *lent.w += Wrapping(10);
    let mut via = || *lent.w += Wrapping(1);
    via();
    println!("lent {:?}", w);

    // A whole assignment of the captured part, beside it.
    let mut d = C { w: Wrapping(1), n: 0 };
    let mut set = || d.w = Wrapping(7);
    set();
    println!("set {:?}", d);
}
