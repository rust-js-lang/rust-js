//! A library's `io::Write` that logs each `write`, and its generic
//! function that writes into a caller's: std's `write_fmt` writes each
//! piece by the writer's `write_all`, its own where it writes one (#2652).
use std::io::{self, Write};

pub struct Logged(pub Vec<u8>);

impl Write for Logged {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        println!("dep's write {:?}", String::from_utf8_lossy(buf));
        self.0.extend_from_slice(buf);
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

pub fn greet<W: Write>(w: &mut W, n: u32) -> io::Result<()> {
    write!(w, "hi {} and {}", n, n + 1)
}
