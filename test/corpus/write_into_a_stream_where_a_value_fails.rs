//@ run-fail: a formatting trait implementation returned an error when the underlying stream did not
// A `write!` into stdout of a value whose `Display` fails, in a crate where
// nothing prints as it's formatted: what was written before it is written,
// `xpartial`, then std's `write_fmt` panics, as `print!`'s does (#2657).
use std::fmt;
use std::io::{self, Write};

struct Bad;

impl fmt::Display for Bad {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("partial")?;
        Err(fmt::Error)
    }
}

fn main() {
    let n = std::hint::black_box(5);
    write!(io::stdout(), "plain {n}\n").unwrap();
    let _ = write!(io::stdout(), "x{}y", Bad);
}
