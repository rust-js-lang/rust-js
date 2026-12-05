//! A consumer giving the library's generic `decode_utf16` its own
//! iterator, which the library's JS steps as what its consumer gives,
//! decoded as native Rust does (#2598).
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
        units: vec![0x61, 0xD800, 0x62, 0xD83D, 0xDE00],
        at: 0,
    }
}

pub fn main() {
    dep::decoded(units);
    dep::given(units());
    println!("{}", dep::any(units()));
    println!("{}", dep::any([0x41u16, 0xDC00]));
}
