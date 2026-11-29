// A `&mut [u8]` written only as a `&mut dyn io::Write`: its `write_all`
// past its room gives `Err(WriteZero)`, though nothing else the crate
// writes may fail (#2656), and each write re-points the slice the `dyn` is
// made of (#2662).
use std::io::Write;

fn main() {
    let mut buf = [0u8; 3];
    let mut s: &mut [u8] = &mut buf;
    let d: &mut dyn Write = &mut s;
    let a = d.write_all(b"ab").map_err(|e| e.kind());
    let b = d.write_all(b"cd").map_err(|e| e.kind());
    println!("{a:?} {b:?} {}", s.len());
    println!("{buf:?}");
}
