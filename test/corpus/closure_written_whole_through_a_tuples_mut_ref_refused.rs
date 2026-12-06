//@ compile-fail: assigning a whole value through a `&mut`
// A closure written whole through a tuple's part that holds a `&mut` to it,
// `*t.0 = make(100)`: refused, as a `&mut` to a function is the function
// (ADR 0099). Before, it gave the tuple's part another, `t[0] = ..`, and
// `c` kept the old function (#2740).

fn make(k: u32) -> impl FnMut(u32) -> u32 {
    move |x| x + k
}

fn main() {
    let mut c = make(1);
    {
        let t = (&mut c, 5);
        *t.0 = make(100);
        println!("{}", t.1);
    }
    println!("{}", c(0));
}
