// `char::decode_utf16` and the free `std::char::decode_utf16` of the crate's
// own iterator, decoded as native Rust does in both builds: given where
// it's made, and by generic code that makes it, `make()`, is given it, or
// takes any `IntoIterator` of `u16`s. The plain build's `$decodeUtf16`
// steps the JS iterator of it; std's build, its compiled `DecodeUtf16`,
// given the `Iterator` dictionary generic code's caller gives as the
// `IntoIterator` dictionary's `IntoIter` (#2598).
struct Units {
    units: Vec<u16>,
    at: usize,
}

impl Iterator for Units {
    type Item = u16;

    fn next(&mut self) -> Option<u16> {
        let unit = self.units.get(self.at).copied();
        println!("step {unit:?}");
        self.at += 1;
        unit
    }
}

fn units() -> Units {
    Units {
        units: vec![0x61, 0xD800, 0x62, 0xD83D, 0xDE00, 0xDC00],
        at: 0,
    }
}

fn made<I: Iterator<Item = u16>, F: Fn() -> I>(make: F) {
    for r in std::char::decode_utf16(make()) {
        println!("{r:?}");
    }
    let unpaired: Vec<Result<char, u16>> = char::decode_utf16(make())
        .map(|r| r.map_err(|e| e.unpaired_surrogate()))
        .collect();
    println!("{unpaired:?}");
}

fn given<I: Iterator<Item = u16>>(it: I) {
    for r in std::char::decode_utf16(it) {
        println!("{r:?}");
    }
}

fn any<T: IntoIterator<Item = u16>>(t: T) -> String {
    char::decode_utf16(t)
        .map(|r| r.map_or_else(|e| format!("<{e}>"), String::from))
        .collect()
}

fn main() {
    for r in std::char::decode_utf16(units()) {
        println!("{r:?}");
    }
    let mut decoded = char::decode_utf16(units());
    println!("{:?} {:?}", decoded.next(), decoded.size_hint());
    println!("{:?}", decoded.collect::<Vec<_>>());
    made(units);
    given(units());
    println!("{}", any(units()));
    println!("{}", any(vec![0x41u16, 0xDBFF]));
}
