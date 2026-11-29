// A `write!` into a `Vec<u8>` or a standard stream, its type known, is
// written as std's `write_fmt` writes it where a value can tell: what's
// written before a value whose `Display` fails is kept, then std's panic;
// and a `Display` that prints, written into stdout, prints after the
// pieces before it, as `print!`'s does (#2657). Where no value may fail or
// print it's its text, as no piece can tell it apart.
use std::fmt;
use std::io::{self, Write};

struct Bad;

impl fmt::Display for Bad {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("partial")?;
        Err(fmt::Error)
    }
}

struct Loud;

impl fmt::Display for Loud {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        println!("[loud is shown]");
        f.write_str("loud")
    }
}

fn main() {
    let n = std::hint::black_box(5);
    let mut v: Vec<u8> = Vec::new();
    write!(v, "plain {n} ").unwrap();
    let caught = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let _ = write!(v, "a{}b", Bad);
    }));
    println!("{} {:?}", caught.is_err(), String::from_utf8(v.clone()).unwrap());
    write!(v, " v {} end", Loud).unwrap();
    println!("{:?}", String::from_utf8(v).unwrap());

    let caught = std::panic::catch_unwind(|| {
        let _ = write!(io::stdout(), "x{}y", Bad);
    });
    println!();
    println!("{}", caught.is_err());
    let caught = std::panic::catch_unwind(|| {
        let _ = write!(io::stderr(), "e{}f", Bad);
    });
    eprintln!();
    println!("{}", caught.is_err());
    let mut out = io::stdout();
    write!(out, "out {n} {} end\n", Loud).unwrap();
    writeln!(io::stderr(), "err {}", Loud).unwrap();
}
