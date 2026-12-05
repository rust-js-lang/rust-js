//@ library-differs
// Generic code's `op=` of a type parameter given a `Wrapping` or a
// `Saturating`, `*a += b` of a `T: AddAssign`, is given std's impl's
// dictionary, which assigns the result through the box generic code's
// `&mut` is: in place where the caller's `&mut` is an object's cell, so
// each name for the value sees it, and copied back where it's a box of its
// own (#2710), where the program was refused. Every `op=` of each, by its
// own type, by its number and by `&`, at every width; a fold in generic
// code; a field of the crate's struct, a generic struct's, a `Vec`'s item,
// a slice's and a nested one's; generic code over a slice, by `iter_mut`
// and by index; and a copy taken before, which keeps what it was: each copy
// row's type is its own, so no other row's write decides its copy.
use std::fmt::Debug;
use std::num::{Saturating, Wrapping};
use std::ops::{
    AddAssign, BitAndAssign, BitOrAssign, BitXorAssign, DivAssign, MulAssign, RemAssign, ShlAssign, ShrAssign,
    SubAssign,
};

fn add<T: AddAssign>(a: &mut T, b: T) {
    *a += b;
}

fn sub<T: SubAssign>(a: &mut T, b: T) {
    *a -= b;
}

fn mul<T: MulAssign>(a: &mut T, b: T) {
    *a *= b;
}

fn div<T: DivAssign>(a: &mut T, b: T) {
    *a /= b;
}

fn rem<T: RemAssign>(a: &mut T, b: T) {
    *a %= b;
}

fn bits<T: BitAndAssign + BitOrAssign + BitXorAssign + Copy>(a: &mut T, and: T, or: T, xor: T) {
    *a &= and;
    *a |= or;
    *a ^= xor;
}

fn shifts<T: ShlAssign<usize> + ShrAssign<usize>>(a: &mut T, left: usize, right: usize) {
    *a <<= left;
    *a >>= right;
}

fn by<T: AddAssign<N>, N>(a: &mut T, n: N) {
    *a += n;
}

fn by_ref<T: for<'a> MulAssign<&'a T>>(a: &mut T, b: &T) {
    *a *= b;
}

fn total<T: AddAssign + Copy>(items: &[T], init: T) -> T {
    let mut t = init;
    for &x in items {
        let before = t;
        t += x;
        let _ = before;
    }
    t
}

fn steps<T: AddAssign + Copy + Debug>(start: T, step: T, n: usize) -> Vec<T> {
    let mut at = start;
    let mut seen = Vec::new();
    for _ in 0..n {
        seen.push(at);
        at += step;
    }
    seen
}

fn each<T: SubAssign + Copy>(xs: &mut [T], by: T) {
    for x in xs.iter_mut() {
        *x -= by;
    }
}

fn indexed<T: MulAssign + Copy>(xs: &mut [T], by: T) {
    for i in 0..xs.len() {
        xs[i] *= by;
    }
}

#[derive(Clone, Copy, Debug)]
struct Counter {
    hits: Wrapping<u16>,
    misses: Saturating<u8>,
}

#[derive(Clone, Copy, Debug)]
struct P<T> {
    a: T,
    b: u8,
}

fn bump<T: AddAssign + Copy>(p: &mut P<T>, by: T) {
    p.a += by;
}

#[derive(Clone, Copy, Debug)]
struct Copied {
    w: Wrapping<i64>,
}

fn main() {
    // Each `op=`, past each end of its range.
    let mut a = Wrapping(1u8);
    add(&mut a, Wrapping(255));
    let mut b = Wrapping(0u16);
    sub(&mut b, Wrapping(1));
    let mut c = Wrapping(70_000u32);
    mul(&mut c, Wrapping(70_000));
    let mut d = Wrapping(i32::MIN);
    div(&mut d, Wrapping(-1));
    let mut e = Wrapping(-7i32);
    rem(&mut e, Wrapping(3));
    let mut f = Wrapping(u64::MAX);
    add(&mut f, Wrapping(2));
    // A `usize`'s within its range, whose width is the target's.
    let mut g = Wrapping(7usize);
    mul(&mut g, Wrapping(3));
    println!("{a} {b} {c} {d} {e} {f} {g}");
    let mut h = Wrapping(0b1100u8);
    bits(&mut h, Wrapping(0b1010), Wrapping(0b0001), Wrapping(0b1111_0000));
    let mut k = Wrapping(0x8001u16);
    shifts(&mut k, 3, 1);
    let mut l = Wrapping(1u32);
    shifts(&mut l, 35, 2);
    println!("{h} {k} {l}");

    // A `Saturating`'s, at each end.
    let mut s = Saturating(250u8);
    add(&mut s, Saturating(10));
    let mut t = Saturating(i32::MIN + 1);
    sub(&mut t, Saturating(5));
    let mut u = Saturating(-3i32);
    mul(&mut u, Saturating(i32::MAX));
    let mut v = Saturating(i32::MIN);
    div(&mut v, Saturating(-1));
    let mut w = Saturating(17u64);
    rem(&mut w, Saturating(5));
    let mut x = Saturating(0b0110usize);
    bits(&mut x, Saturating(0b0011), Saturating(0b1000), Saturating(0b0001));
    println!("{s} {t} {u} {v} {w} {x}");

    // By its number, and by `&`.
    let mut n = Wrapping(200u8);
    by(&mut n, 100u8);
    let mut m = Wrapping(3u32);
    by_ref(&mut m, &Wrapping(u32::MAX));
    let mut q = Saturating(100i32);
    by(&mut q, i32::MAX);
    println!("{n} {m} {q}");

    // A fold, its own copy before each step, and the values it steps.
    println!("{}", total(&[Wrapping(200u8), Wrapping(100), Wrapping(1)], Wrapping(0)));
    println!("{}", total(&[Saturating(200u8), Saturating(100)], Saturating(0)));
    println!("{:?}", steps(Wrapping(250u8), Wrapping(3), 4));

    // A field, a generic struct's, a `Vec`'s item, a slice's and a nested
    // one's.
    let mut counter = Counter {
        hits: Wrapping(u16::MAX),
        misses: Saturating(254),
    };
    add(&mut counter.hits, Wrapping(2));
    add(&mut counter.misses, Saturating(9));
    println!("{counter:?}");
    let mut p = P { a: Wrapping(255u8), b: 7 };
    bump(&mut p, Wrapping(2));
    println!("{p:?}");
    let mut items = vec![Wrapping(1u32), Wrapping(u32::MAX)];
    add(&mut items[1], Wrapping(2));
    let slice = &mut items[..];
    sub(&mut slice[0], Wrapping(2));
    let mut nested = vec![vec![Wrapping(1u8)], vec![Wrapping(2u8), Wrapping(200)]];
    mul(&mut nested[1][1], Wrapping(2));
    println!("{items:?} {nested:?}");

    // Generic code over a slice, by `iter_mut` and by index.
    let mut row = [Wrapping(1u8), Wrapping(2), Wrapping(3)];
    each(&mut row, Wrapping(2));
    let mut grid = vec![Saturating(100u8), Saturating(3)];
    indexed(&mut grid, Saturating(3));
    println!("{row:?} {grid:?}");

    // A copy taken before keeps what it was: a variable's, a field's of
    // the crate's struct and of a generic one, a `Vec`'s item's.
    let mut own = Wrapping(10i16);
    let kept = own;
    add(&mut own, Wrapping(i16::MAX));
    println!("{kept} {own}");
    let mut copied = Copied { w: Wrapping(i64::MAX) };
    let before = copied;
    add(&mut copied.w, Wrapping(1));
    let after = copied;
    sub(&mut copied.w, Wrapping(1));
    println!("{before:?} {after:?} {copied:?}");
    let mut held = P { a: Saturating(5i8), b: 1 };
    let first = held;
    bump(&mut held, Saturating(i8::MAX));
    println!("{first:?} {held:?}");
    let mut list = vec![Wrapping(1u128), Wrapping(u128::MAX)];
    let item = list[1];
    add(&mut list[1], Wrapping(5));
    println!("{item} {list:?}");
}
