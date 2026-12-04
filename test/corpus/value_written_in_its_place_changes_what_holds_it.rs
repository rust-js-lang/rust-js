// A value of std's struct that JS holds as no object, a `Duration`'s
// number, a `PathBuf`'s string, a `NonZeroU32`'s number, and a fieldless
// enum's name, written through its place, `a.d += d`, `a.path.push(..)` or
// a `&mut` of the field, changes the object holding it in place, so a copy
// or a clone of that object made before is one apart. The analysis of
// what's changed in place asked a rule of its own whether such a value is
// an object, any struct being one, and so took the write for one in place
// of the value, leaving out the holder's copy: `b`, a copy of `a`, changed
// with it (#2685). Now it asks the representation, whose answer the write
// itself follows: a struct, a tuple and an array of `Duration`s, a struct
// of a `PathBuf` cloned, written directly and through a function's `&mut`,
// and a `NonZeroU32` and a fieldless enum written through a `&mut` of the
// field, each copied before, the last two's copies no longer copying the
// field's value, a number and a string, apart. No `&mut Duration` written
// through a function: that write, `*d += ..`, took `Duration` for an object
// changed in place, so every copy of what holds one was made.
use std::num::NonZeroU32;
use std::path::PathBuf;
use std::time::Duration;

#[derive(Clone, Copy, Debug)]
struct Timer {
    elapsed: Duration,
    ticks: u32,
}

#[derive(Clone, Debug)]
struct Location {
    path: PathBuf,
    depth: u32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
enum Light {
    Red,
    Green,
}

#[derive(Clone, Copy, Debug)]
struct Signal {
    light: Light,
    count: NonZeroU32,
}

fn descend(path: &mut PathBuf, into: &str) {
    path.push(into);
}

fn switch(light: &mut Light) {
    *light = match *light {
        Light::Red => Light::Green,
        Light::Green => Light::Red,
    };
}

fn double(count: &mut NonZeroU32) {
    *count = count.saturating_mul(NonZeroU32::new(2).unwrap());
}

fn main() {
    let mut timer = Timer {
        elapsed: Duration::from_millis(5),
        ticks: 1,
    };
    let before = timer;
    timer.elapsed += Duration::from_millis(7);
    println!("{:?} {:?}", timer, before);
    let saved = timer;
    timer.elapsed -= Duration::from_millis(2);
    println!("{:?} {:?}", timer, saved);

    let mut pair = (Duration::from_secs(1), 2u8);
    let kept = pair;
    pair.0 += Duration::from_secs(3);
    println!("{:?} {:?}", pair, kept);

    let mut laps = [Duration::from_secs(1); 2];
    let first = laps;
    laps[0] += Duration::from_secs(5);
    laps[1] -= Duration::from_millis(500);
    println!("{:?} {:?}", laps, first);

    let mut at = Location {
        path: PathBuf::from("a"),
        depth: 0,
    };
    let start = at.clone();
    at.path.push("b");
    println!("{:?} {:?}", at, start);
    let middle = at.clone();
    descend(&mut at.path, "c");
    println!("{:?} {:?}", at, middle);

    let mut signal = Signal {
        light: Light::Red,
        count: NonZeroU32::new(3).unwrap(),
    };
    let was = signal;
    switch(&mut signal.light);
    double(&mut signal.count);
    println!("{:?} {:?} {}", signal, was, signal.light == was.light);
}
