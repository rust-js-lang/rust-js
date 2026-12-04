// std's `op=` of a part, `s.w += Wrapping(10)` of a `Copy` struct's
// field, writes the part whole, `s.w = [..]`, which changes the struct in
// place: a copy taken before keeps what it was, as Rust's copies do
// (#2708), where it changed with the original. Each place a part is: a
// field, a nested field, an array's index and a slice's, a tuple's
// field, a field through a `&mut`, a `ref mut` binding's; every `op=` of
// a `Wrapping` and a `Saturating`, by its own type and by its number; a
// `Duration` field's, a number in JS; a copy taken before, between and
// after; generic code's copy and a generic struct's field. Each row's
// struct is its own type, so no row's copy is decided by another's write.
use std::num::{Saturating, Wrapping};
use std::time::Duration;

#[derive(Clone, Copy, Debug)]
struct S {
    w: Wrapping<u8>,
    n: u8,
}

#[derive(Clone, Copy, Debug)]
struct Inner {
    w: Wrapping<u8>,
    n: u8,
}

#[derive(Clone, Copy, Debug)]
struct Outer {
    inner: Inner,
    tag: char,
}

#[derive(Clone, Copy, Debug)]
struct Given {
    w: Wrapping<u8>,
    n: u8,
}

#[derive(Clone, Copy, Debug)]
struct Bound {
    w: Wrapping<u32>,
    n: u8,
}

#[derive(Clone, Copy, Debug)]
struct Sat {
    k: Saturating<i8>,
}

#[derive(Clone, Copy, Debug)]
struct Pair<T> {
    a: T,
    b: T,
}

#[derive(Clone, Copy, Debug)]
struct Timed {
    d: Duration,
    runs: u32,
}

fn through(given: &mut Given) {
    given.w += Wrapping(10);
}

fn first_doubled(items: &mut [Wrapping<u32>]) {
    items[0] *= Wrapping(2);
}

fn snapshot<T: Copy>(value: &T) -> T {
    *value
}

fn main() {
    // The issue's.
    let mut s = S { w: Wrapping(250), n: 1 };
    let t = s;
    s.w += Wrapping(10);
    println!("field {:?} {:?}", s, t);

    // Each `op=` of a `Wrapping`, a copy taken before each.
    let mut s = S { w: Wrapping(200), n: 2 };
    let mut copies = Vec::new();
    copies.push(s);
    s.w += Wrapping(100);
    copies.push(s);
    s.w -= Wrapping(50);
    copies.push(s);
    s.w *= Wrapping(3);
    copies.push(s);
    s.w /= Wrapping(4);
    copies.push(s);
    s.w %= Wrapping(7);
    copies.push(s);
    s.w <<= 6;
    copies.push(s);
    s.w >>= 1;
    copies.push(s);
    s.w &= Wrapping(0x60);
    copies.push(s);
    s.w |= Wrapping(0x0f);
    copies.push(s);
    s.w ^= Wrapping(0xff);
    copies.push(s);
    s.w += 7;
    copies.push(s);
    s.w -= &Wrapping(1);
    println!("ops {:?} {:?}", s, copies);

    // Each of a `Saturating`.
    let mut sat = Sat { k: Saturating(100) };
    let mut sats = vec![sat];
    sat.k += Saturating(100);
    sats.push(sat);
    sat.k -= Saturating(-30);
    sats.push(sat);
    sat.k *= Saturating(-2);
    sats.push(sat);
    sat.k /= Saturating(3);
    sats.push(sat);
    sat.k %= Saturating(40);
    sats.push(sat);
    sat.k &= Saturating(0x3c);
    sats.push(sat);
    sat.k |= Saturating(3);
    sats.push(sat);
    sat.k ^= Saturating(1);
    sats.push(sat);
    sat.k -= 100;
    println!("saturating {:?} {:?}", sat, sats);

    // A nested field: copies of the whole and of the part.
    let mut outer = Outer {
        inner: Inner { w: Wrapping(1), n: 3 },
        tag: 'o',
    };
    let whole = outer;
    let part = outer.inner;
    outer.inner.w -= Wrapping(2);
    println!("nested {:?} {:?} {:?}", outer, whole, part);

    // An array's index, a slice's through a `&mut`, a tuple's field.
    let mut items = [Wrapping(1u8), Wrapping(2)];
    let items_before = items;
    let i = 1;
    items[i] *= Wrapping(200);
    println!("index {:?} {:?}", items, items_before);
    let mut row = [Wrapping(u32::MAX - 6), Wrapping(8), Wrapping(9)];
    let row_before = row;
    first_doubled(&mut row);
    println!("slice {:?} {:?}", row, row_before);
    let mut tuple = (Wrapping(3u16), 4u8);
    let tuple_before = tuple;
    tuple.0 <<= 15;
    println!("tuple {:?} {:?}", tuple, tuple_before);
    let mut sat_tuple = (Saturating(-100i8), 0u8);
    let sat_tuple_before = sat_tuple;
    sat_tuple.0 -= Saturating(100);
    println!("saturating tuple {:?} {:?}", sat_tuple, sat_tuple_before);

    // Through a `&mut` the struct is given by, and a `ref mut` binding.
    let mut given = Given { w: Wrapping(0), n: 9 };
    let given_before = given;
    through(&mut given);
    println!("through {:?} {:?}", given, given_before);
    let mut bound = Bound {
        w: Wrapping(u32::MAX - 2),
        n: 4,
    };
    let bound_before = bound;
    let Bound { ref mut w, .. } = bound;
    *w += Wrapping(5);
    println!("ref mut {:?} {:?}", bound, bound_before);

    // A copy taken between two `op=`s, and after.
    let mut later = S { w: Wrapping(7), n: 0 };
    later.w ^= Wrapping(1);
    let between = later;
    later.w |= Wrapping(8);
    let after = later;
    println!("between {:?} {:?} {:?}", later, between, after);

    // Generic code's copy, and a generic struct's field.
    let mut pair = Pair {
        a: Wrapping(255u8),
        b: Wrapping(1),
    };
    let pair_before = snapshot(&pair);
    let pair_copied = pair;
    pair.a += pair.b;
    let pair_between = snapshot(&pair);
    pair.b -= Wrapping(2);
    println!(
        "generic {:?} {:?} {:?} {:?}",
        pair, pair_before, pair_copied, pair_between
    );

    // A `Duration` field's, a number in JS.
    let mut timed = Timed {
        d: Duration::from_secs(1),
        runs: 0,
    };
    let timed_before = timed;
    timed.d += Duration::from_millis(5);
    let timed_between = timed;
    timed.d -= Duration::from_millis(500);
    println!("duration {:?} {:?} {:?}", timed, timed_before, timed_between);
    // And the parts no `op=` writes, each as it was.
    println!(
        "kept {} {} {} {} {} {}",
        t.n, whole.tag, part.n, given_before.n, bound_before.n, timed_before.runs
    );
}
