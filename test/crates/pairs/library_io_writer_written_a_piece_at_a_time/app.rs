//! A consumer writes into the library's writer, and gives the library's
//! generic code a writer of its own whose `write_all` is its own (#2652).
use std::io::{self, Write};

struct OwnAll(Vec<u8>);

impl Write for OwnAll {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        let n = buf.len().min(2);
        self.0.extend_from_slice(&buf[..n]);
        Ok(n)
    }

    fn write_all(&mut self, buf: &[u8]) -> io::Result<()> {
        println!("own write_all {:?}", String::from_utf8_lossy(buf));
        self.0.push(b'!');
        Ok(())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

pub fn main() {
    let n = std::hint::black_box(5);
    let mut logged = dep::Logged(Vec::new());
    write!(logged, "a{n}b").unwrap();
    dep::greet(&mut logged, n).unwrap();
    println!("{:?}", String::from_utf8(logged.0).unwrap());
    let mut own = OwnAll(Vec::new());
    dep::greet(&mut own, n).unwrap();
    println!("{:?}", own.0);
}
