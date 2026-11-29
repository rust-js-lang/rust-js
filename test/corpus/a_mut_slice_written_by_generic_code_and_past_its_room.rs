//@ library-differs
// std's `Write for &mut [u8]` writes what fits and re-points the slice past
// it; its `write_all`, and `write_fmt` over it, give `Err(WriteZero)` past
// its room (#2656). Generic code given the slice, `B = &mut [u8]`, holds it
// as its in-place cell, so its dictionary re-points that, and the caller's
// slice is what's left; a write past its room, generic or concrete, is an
// `Err` the caller reads, not a panic.
use std::io::{self, Write};

fn all<B: Write>(b: &mut B) -> io::Result<()> {
    b.write_all(b"hello")
}

fn by_value<W: Write>(mut w: W) -> io::Result<()> {
    w.write_all(b"hey")?;
    w.write_all(b"yo")
}

fn twice<B: Write>(b: &mut B) -> io::Result<usize> {
    let n = b.write(b"ab")?;
    let m = b.write(b"cdef")?;
    Ok(n + m)
}

fn nested<B: Write>(b: &mut B) -> io::Result<usize> {
    twice(b)
}

struct Out<W: Write> {
    w: W,
}

impl<W: Write> Out<W> {
    fn put(&mut self, x: u8) -> io::Result<()> {
        write!(self.w, "{x};")
    }
}

fn main() {
    let mut buf = [0u8; 3];
    let mut s: &mut [u8] = &mut buf;
    let r = all(&mut s);
    println!("{:?} {:?}", r.map_err(|e| e.kind()), buf);

    let mut buf = [0u8; 8];
    let mut s: &mut [u8] = &mut buf;
    let r = all(&mut s);
    let left = s.len();
    println!("{:?} {:?} {}", r.map_err(|e| e.kind()), buf, left);

    let mut buf = [0u8; 4];
    let r = by_value(&mut buf[..]);
    println!("{:?} {:?}", r.map_err(|e| e.kind()), buf);

    let mut buf = [0u8; 8];
    let s: &mut [u8] = &mut buf;
    let r = by_value(s);
    println!("{:?} {:?}", r.map_err(|e| e.kind()), buf);

    let mut buf = [0u8; 5];
    let mut s: &mut [u8] = &mut buf;
    let r = twice(&mut s);
    println!("{:?} {}", r.map_err(|e| e.kind()), s.len());
    println!("{buf:?}");

    let mut buf = [0u8; 5];
    let mut s: &mut [u8] = &mut buf;
    let r = nested(&mut s);
    println!("{:?} {}", r.map_err(|e| e.kind()), s.len());
    println!("{buf:?}");

    let mut buf = [0u8; 7];
    let mut o = Out { w: &mut buf[..] };
    let a = o.put(12).map_err(|e| e.kind());
    let b = o.put(34).map_err(|e| e.kind());
    let c = o.put(56).map_err(|e| e.kind());
    println!("{a:?} {b:?} {c:?} {}", o.w.len());
    println!("{buf:?}");

    let mut buf = [0u8; 3];
    let mut s: &mut [u8] = &mut buf;
    let r = s.write_all(b"hello");
    let left = s.len();
    println!("{:?} {:?} {left}", r.map_err(|e| e.kind()), buf);

    let mut buf = [0u8; 3];
    let mut s: &mut [u8] = &mut buf;
    let r = write!(s, "hello");
    println!("{:?} {:?}", r.map_err(|e| e.kind()), buf);

    let mut buf = [0u8; 3];
    let mut s: &mut [u8] = &mut buf;
    let n = s.write(b"abcd").map_err(|e| e.kind());
    let m = s.write(b"x").map_err(|e| e.kind());
    println!("{n:?} {m:?} {buf:?}");

    let mut buf = [0u8; 2];
    let mut s: &mut [u8] = &mut buf;
    match s.write_all(b"abc") {
        Ok(()) => println!("ok"),
        Err(e) => println!("err {e}"),
    }

    let mut buf = [0u8; 2];
    let mut s: &mut [u8] = &mut buf;
    if let Err(e) = writeln!(s, "{}", 123) {
        println!("err {:?}", e.kind());
    }
    println!("{buf:?}");

    let mut buf = [0u8; 3];
    let mut s: &mut [u8] = &mut buf;
    let d: &mut dyn Write = &mut s;
    let r = d.write_all(b"abcd").map_err(|e| e.kind());
    println!("{r:?} {buf:?}");
}
