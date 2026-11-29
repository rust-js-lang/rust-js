//@ library-differs
// A `&mut` to a place that holds a `&mut` to an object, made a `&mut dyn
// Trait` whose `Self` is that `&mut`: its impl, `impl<T> Trait for &mut T`'s
// or std's, takes `&mut self` as generic code holds it, a box of the
// object's in-place cell, so the pair holds the place so too (#2662).
use std::io::Write;

trait Push {
    fn put(&mut self, x: u8);
}

impl Push for Vec<u8> {
    fn put(&mut self, x: u8) {
        self.push(x);
    }
}

impl<T: Push + ?Sized> Push for &mut T {
    fn put(&mut self, x: u8) {
        (**self).put(x + 1);
    }
}

fn main() {
    let mut v: Vec<u8> = Vec::new();
    let mut r = &mut v;
    let d: &mut dyn Push = &mut r;
    d.put(1);
    d.put(5);
    println!("{v:?}");

    let mut r = &mut v;
    let d: &mut dyn Write = &mut r;
    d.write_all(b"!").unwrap();
    write!(d, "{}", 7).unwrap();
    println!("{v:?}");
}
