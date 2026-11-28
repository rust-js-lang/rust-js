// A `write!` into an `io::Write` is written a piece at a time, as std's
// `write_fmt` writes it: each piece one `write_all` of its bytes, the
// writer's own `write_all` where it writes one, else std's over its
// `write` (#2652, ADR 1135). So a writer that logs each `write`, or writes
// part of what it's given, or fails at one, sees what native Rust's sees:
// concrete, generic, through a `dyn` and a `&mut`, an `Arguments` given
// on, a value's own `Display`, and std's writers given to generic code.
use std::fmt;
use std::io::{self, Write};

struct Logged(Vec<u8>);

impl Write for Logged {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        println!("write {:?}", String::from_utf8_lossy(buf));
        self.0.extend_from_slice(buf);
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

// A `write` that takes two bytes at a time, and a `write_all` of its own.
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

// A `write` of at most three bytes that fails at its third call.
struct ThirdFails(Vec<u8>, u32);

impl Write for ThirdFails {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        self.1 += 1;
        if self.1 == 3 {
            return Err(io::Error::other("third"));
        }
        let n = buf.len().min(3);
        self.0.extend_from_slice(&buf[..n]);
        Ok(n)
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

// A writer whose own `write_fmt` takes the text whole.
struct OwnFmt(Vec<u8>);

impl Write for OwnFmt {
    fn write(&mut self, buf: &[u8]) -> io::Result<usize> {
        println!("own fmt's write {:?}", String::from_utf8_lossy(buf));
        self.0.extend_from_slice(buf);
        Ok(buf.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }

    fn write_fmt(&mut self, args: fmt::Arguments<'_>) -> io::Result<()> {
        let s = args.to_string();
        println!("own write_fmt {s:?}");
        self.write_all(s.as_bytes())
    }
}

struct Point(i32);

impl fmt::Display for Point {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "<{}|{:>4}>", self.0, -self.0)
    }
}

// A `Display` that fails after writing a piece.
struct Bad;

impl fmt::Display for Bad {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("partial")?;
        Err(fmt::Error)
    }
}

// A `Display` that prints as it's written.
struct Loud;

impl fmt::Display for Loud {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        println!("[loud is shown]");
        f.write_str("loud")
    }
}

fn generic<W: Write>(w: &mut W, n: u32) {
    write!(w, "hi {} and {}", n, n + 1).unwrap();
}

fn through_dyn(w: &mut dyn Write, n: u32) {
    writeln!(w, "dyn {n}").unwrap();
}

fn relay<W: Write>(w: &mut W, args: fmt::Arguments<'_>) -> io::Result<()> {
    w.write_fmt(args)
}

fn shown<W: Write>(w: &mut W, p: &Point) -> io::Result<()> {
    write!(w, "[{}] {:?} {:.2}", p, "q\"", 1.5f64)
}

fn failing<W: Write>(w: &mut W, n: u32) -> io::Result<()> {
    write!(w, "hello {} and {}", n, n + 1)?;
    Ok(())
}

fn main() {
    let n = std::hint::black_box(5);

    let mut logged = Logged(Vec::new());
    write!(logged, "a{n}b").unwrap();
    generic(&mut logged, n);
    through_dyn(&mut logged, n);
    relay(&mut logged, format_args!("r{}s", Point(n as i32))).unwrap();
    let p = Point(7);
    write!(logged, "{} {}", p, 'c').unwrap();
    shown(&mut logged, &p).unwrap();
    let by_ref = &mut logged;
    write!(by_ref, "ref{n}").unwrap();
    println!("{:?}", String::from_utf8(logged.0).unwrap());

    let mut own = OwnAll(Vec::new());
    write!(own, "a{n}b").unwrap();
    write!(own, "plain").unwrap();
    generic(&mut own, n);
    through_dyn(&mut own, n);
    println!("{:?}", own.0);

    let mut fails = ThirdFails(Vec::new(), 0);
    let r = write!(fails, "abcdef{n}gh");
    println!("{:?} {:?}", r.map_err(|e| e.to_string()), String::from_utf8_lossy(&fails.0));
    let mut fails = ThirdFails(Vec::new(), 0);
    let r = failing(&mut fails, n);
    println!("{:?} {:?}", r.map_err(|e| e.to_string()), String::from_utf8_lossy(&fails.0));

    let mut own_fmt = OwnFmt(Vec::new());
    write!(own_fmt, "a{n}b").unwrap();
    generic(&mut own_fmt, n);
    println!("{:?}", String::from_utf8(own_fmt.0).unwrap());

    let mut bad = Logged(Vec::new());
    let caught = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
        let _ = write!(bad, "a{}b", Bad);
    }));
    println!("{} {:?}", caught.is_err(), String::from_utf8(bad.0).unwrap());

    let mut bytes: Vec<u8> = Vec::new();
    failing(&mut bytes, n).unwrap();
    println!("{:?}", String::from_utf8_lossy(&bytes));
    write!(io::stdout(), "before ").unwrap();
    relay(&mut io::stdout(), format_args!("out {} {}\n", n, Loud)).unwrap();
}
