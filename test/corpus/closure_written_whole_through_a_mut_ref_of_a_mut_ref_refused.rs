//@ compile-fail: assigning a whole value through a `&mut`
// A closure written whole through a `&mut` to a `&mut` to it, `**rr =
// make(100)`, is refused, as `*r = make(100)` is: each `&mut` is the
// function (ADR 0099), whose JS has no place a write could change. Before,
// it gave `r`, the `&mut` the write went through, the new function, and
// `c` kept the old one (#2704).

fn make(k: u32) -> impl FnMut(u32) -> u32 {
    move |x| x + k
}

fn main() {
    let mut c = make(1);
    {
        let mut r = &mut c;
        let rr = &mut r;
        **rr = make(100);
    }
    println!("{}", c(0));
}
