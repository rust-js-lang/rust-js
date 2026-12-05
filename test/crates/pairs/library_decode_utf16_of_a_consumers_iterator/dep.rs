//! A library's generic code that decodes as UTF-16 what its consumer's
//! iterator gives, `char::decode_utf16`, of one it makes, `make()`, one it's
//! given, and any `IntoIterator` of `u16`s (#2598).
pub fn decoded<I: Iterator<Item = u16>, F: Fn() -> I>(make: F) {
    for r in std::char::decode_utf16(make()) {
        println!("{r:?}");
    }
}

pub fn given<I: Iterator<Item = u16>>(it: I) {
    for r in char::decode_utf16(it) {
        println!("{:?}", r.map_err(|e| e.unpaired_surrogate()));
    }
}

pub fn any<T: IntoIterator<Item = u16>>(t: T) -> String {
    char::decode_utf16(t)
        .map(|r| r.map_or_else(|e| format!("<{e}>"), String::from))
        .collect()
}
