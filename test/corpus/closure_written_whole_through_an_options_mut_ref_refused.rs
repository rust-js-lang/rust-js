//@ compile-fail: assigning a whole value through a `&mut`
// A closure written whole through the `&mut` an `Option` held, `if let
// Some(f) = o { *f = make(100) }`: refused, as a `&mut` to a function is
// the function (ADR 0099). Before, it gave the `Option`'s variable another,
// `o = make(100)` of a `const`, and `c` kept the old function (#2740).

fn make(k: u32) -> impl FnMut(u32) -> u32 {
    move |x| x + k
}

fn main() {
    let mut c = make(1);
    let o = Some(&mut c);
    if let Some(f) = o {
        *f = make(100);
    }
    println!("{}", c(0));
}
