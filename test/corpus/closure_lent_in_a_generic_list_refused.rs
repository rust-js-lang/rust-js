//@ compile-fail: inside `List<F>`, which holds it as its caller does where `run` calls it
// A `&mut dyn FnMut` of a closure given to generic code in a field of a
// generic struct that holds itself, a list's link, `Option<Box<List<F>>>`, is
// refused (#2724): each link holds a closure in its field's box, which no
// read through of a shape reaches.

struct List<F> {
    f: F,
    next: Option<Box<List<F>>>,
}

fn run<F: FnMut(u32) -> u32>(l: List<F>) -> u32 {
    let mut l = l;
    let mut t = (l.f)(1);
    while let Some(mut next) = l.next {
        t += (next.f)(2);
        l = *next;
    }
    t
}

fn main() {
    let mut c = |x: u32| x + 1;
    let mut d = |x: u32| x * 10;
    let (a, b): (&mut dyn FnMut(u32) -> u32, &mut dyn FnMut(u32) -> u32) = (&mut c, &mut d);
    println!("{}", run(List { f: a, next: Some(Box::new(List { f: b, next: None })) }));
}
