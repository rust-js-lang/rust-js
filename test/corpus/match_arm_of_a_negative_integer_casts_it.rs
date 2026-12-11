//@ native: wasm32
// MIR switches on an integer by its bits, an `i8`'s `-1` its `255`: each
// arm knows the value it matched sign-extended, so a cast in it converts,
// `a as u8` of `-1` is `255`. The arm took the bits for the value, `255`,
// already a `u8`'s, so the cast was dropped and gave `-1` (nightly #2757,
// Rustlantis seed 12478482).
use std::hint::black_box;

fn narrow(a: i16) -> u16 {
    match a {
        0 => 1,
        -26883 => a as u16,
        _ => 2,
    }
}

fn each(a: i8) -> (u8, u32, i64, u64) {
    match a {
        -1 => (a as u8, a as u32, a as i64, a as u64),
        -128 => (a as u8, a as u32, a as i64, a as u64),
        _ => (0, 0, 0, 0),
    }
}

fn wide(a: i32) -> (u32, u16, u8) {
    match a {
        -2 => (a as u32, a as u16, a as u8),
        i32::MIN => (a as u32, a as u16, a as u8),
        _ => (0, 0, 0),
    }
}

fn pointer(a: isize) -> usize {
    match a {
        -7 => a as usize,
        _ => 0,
    }
}

// The rest, past each value listed: the least `i8` listed, the rest from
// `-127`, whose cast still converts.
fn rest(a: i8) -> u8 {
    match a {
        -128 => 0,
        _ => a as u8,
    }
}

fn main() {
    println!("{}", narrow(black_box(-26883)));
    println!("{:?} {:?}", each(black_box(-1)), each(black_box(-128)));
    println!("{:?} {:?}", wide(black_box(-2)), wide(black_box(i32::MIN)));
    println!("{}", pointer(black_box(-7)));
    println!("{} {} {}", rest(black_box(-127)), rest(black_box(-1)), rest(black_box(5)));
}
