//@ compile-fail: inside `&mut std::vec::Vec<F>`, which holds it as its caller does where `call_last` calls it
// A `&mut` to a boxed function given to generic code inside a `Vec<F>` it
// takes by `&mut` and calls in a closure it gives on as it makes it, of no
// local of its own, `map_or(0, |mut f| f(1))`, is refused (#2724): the
// closure's body is read for what it calls, as one held in a local is
// (#2721).

fn call_last<F: FnMut(u32) -> u32>(fs: &mut Vec<F>) -> u32 {
    fs.pop().map_or(0, |mut f| f(1))
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    let mut fs = vec![&mut boxed];
    println!("{}", call_last(&mut fs));
    println!("{}", boxed(2));
}
