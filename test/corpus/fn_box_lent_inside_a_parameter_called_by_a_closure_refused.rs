//@ compile-fail: inside `std::vec::Vec<F>`, which `calls_later` calls and gives back
// A `&mut` to a boxed function given to generic code inside a `Vec<F>`
// that it gives back in a closure that calls each later is refused
// (#2721): the closure, which its caller calls, would call the place that
// holds the box, though generic code's own body calls none.

fn calls_later<'a, F: FnMut(u32) -> u32 + 'a>(fs: Vec<F>) -> impl FnOnce() -> u32 + 'a {
    move || {
        let mut total = 0;
        for mut f in fs {
            total += f(1);
        }
        total
    }
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    let later = calls_later(vec![&mut boxed]);
    println!("{}", later());
}
