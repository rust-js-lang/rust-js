//@ library-differs
// Generic code's raw pointer to a value of its type parameter, `r as *const
// T` of a `&T`, where each instance is unsized, a slice or a `dyn`, in a
// crate that asks an address: no slot holds such a value, so its pointer
// is to its data, as it is where the type is known, never refused as a
// pointer to an `Rc`'s, a `Box`'s or a reference's value is (#2697;
// nightly #2757's neighbours, `generic_fn_item_takes_generic_forms` beside
// `pointer_constants`).
use std::fmt::Display;

trait Len {
    fn length(&self) -> usize;
}

impl Len for [u8] {
    fn length(&self) -> usize {
        self.len()
    }
}

fn shared<T: ?Sized + Len>(r: &T) -> *const T {
    println!("shared {}", r.length());
    r
}

fn shown<T: ?Sized + Display>(r: &T) -> *const T {
    r
}

fn main() {
    let bytes = [3u8, 4, 5];
    let p = shared(&bytes[..]);
    println!("{} {}", unsafe { (*p).length() }, std::ptr::eq(p, &bytes[..]));
    let n: &dyn Display = &7;
    let d = shown(n);
    println!("{}", unsafe { &*d });
    // An address asked, so the crate records where its objects are.
    let pair = (1u8, 2u32);
    let (a, b) = (&pair.0 as *const u8 as usize, &pair.1 as *const u32 as usize);
    println!("{}", a.abs_diff(b));
}
