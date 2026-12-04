//@ compile-fail: which `keep` calls and gives back or takes in another parameter
// A `&mut` to a boxed function given for a generic `f: &mut F` that's
// called and given back is refused (#2698, as #1909's `F`): generic code
// calls it, so it must be the function, and its caller writes through what
// comes back, so it must be the place.

fn keep<F: FnMut(u32) -> u32>(f: &mut F) -> &mut F {
    f(0);
    f
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    *keep(&mut boxed) = Box::new(|x| x + 5);
    println!("{}", boxed(2));
}
