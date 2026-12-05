//! A consumer giving its library's generic `op=` a `Wrapping` and a
//! `Saturating`, each past its range, and a copy taken before, which keeps
//! what it was (#2710).
use std::num::{Saturating, Wrapping};

pub fn main() {
    let mut w = Wrapping(250u8);
    let before = w;
    dep::add(&mut w, Wrapping(10));
    let mut s = Saturating(i32::MAX - 1);
    dep::add(&mut s, Saturating(5));
    let mut big = Wrapping(1u64 << 63);
    dep::shifted(&mut big, 1);
    println!("{before} {w} {s} {big}");
    println!("{}", dep::total(&[Wrapping(200u8), Wrapping(100)], Wrapping(1)));
    let mut xs = vec![Saturating(100u8), Saturating(2)];
    dep::scaled(&mut xs, Saturating(3));
    println!("{xs:?}");
    let mut tally = dep::Tally {
        count: Wrapping(1u16),
        step: Wrapping(2),
    };
    let kept = tally;
    tally.down();
    println!("{kept:?} {tally:?}");
}
