//@ compile-fail: inside `impl IntoIterator<Item = F>`, which holds it as its caller does where `call_all` calls it
// A `&mut` to a boxed function given to generic code as an item of an
// `impl IntoIterator<Item = F>` it calls is refused (#2721): what's given
// steps its items as its caller holds them, the place that holds the box.

fn call_all<F: FnMut(u32) -> u32>(fs: impl IntoIterator<Item = F>) -> u32 {
    let mut t = 0;
    for mut f in fs {
        t += f(2);
    }
    t
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    println!("{}", call_all(vec![&mut boxed]));
}
