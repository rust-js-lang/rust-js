//! The library's box of a box, made by the library and boxed again by this
//! crate's call: each dropped once, the inner's drop as the outer's runs.
use dep::{D, boxed, holding};

pub fn main() {
    let count = holding(D(1));
    println!("{}", count());
    drop(count);
    let twice = boxed(boxed(holding(D(2))));
    println!("{}", twice());
    drop(twice);
    println!("end");
}
