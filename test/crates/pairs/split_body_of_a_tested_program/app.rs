// An integration test of a tested program, calling its split function by
// the name its `use` gives it: it imports what the program's contract
// offers, the entry, which the program's JS exports; the body is the
// program's own (#2672).
use dep::{distance, length, normalized};

pub fn main() {
    println!("{}", distance("kitten", "sitting"));
    println!("{:.3}", normalized("kitten", "sitting"));
    println!("{}", length("kitten"));
}
