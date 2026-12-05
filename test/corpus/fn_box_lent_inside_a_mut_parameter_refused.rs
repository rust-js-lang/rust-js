//@ compile-fail: inside `&mut std::vec::Vec<F>`, which holds it as its caller does where `call_each` calls it
// A `&mut` to a boxed function given to generic code inside a `Vec<F>` it
// takes by `&mut` and calls is refused (#2721): its caller holds the `Vec`
// after, so it can't be given one of the functions read through.

fn call_each<F: FnMut(u32) -> u32>(fs: &mut Vec<F>) -> u32 {
    fs.iter_mut().map(|f| f(1)).sum()
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    let mut fs = vec![&mut boxed];
    println!("{}", call_each(&mut fs));
    *fs[0] = Box::new(|x| x + 100);
    println!("{}", boxed(1));
}
