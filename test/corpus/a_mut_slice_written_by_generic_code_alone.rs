// A `&mut [u8]` written only through generic code, its `W: io::Write`: its
// `write_all` past its room gives `Err(WriteZero)` to the caller, as a
// concrete one's does, though nothing else the crate writes may fail
// (#2656).
use std::io::{self, Write};

fn all<B: Write>(b: &mut B) -> io::Result<()> {
    b.write_all(b"hello")
}

fn main() {
    let mut buf = [0u8; 3];
    let mut s: &mut [u8] = &mut buf;
    let r = all(&mut s);
    println!("{:?} {:?}", r.map_err(|e| e.kind()), buf);
    let mut buf = [0u8; 6];
    let mut s: &mut [u8] = &mut buf;
    let r = all(&mut s);
    let left = s.len();
    println!("{:?} {:?} {left}", r.map_err(|e| e.kind()), buf);
}
