//@ compile-fail: inside `std::vec::Vec<F>`, which `call_and_keep` calls and gives back
// A `&mut` to a boxed function given to generic code inside a `Vec<F>` of
// a function-bound `F` that it calls, through generic code of its own, and
// gives back is refused (#2721): what's given would have to be both the
// function it calls and the place its caller writes a new box through
// after.

fn call_each<G: FnMut(u32) -> u32>(fs: &mut [G]) -> u32 {
    fs.iter_mut().map(|f| f(1)).sum()
}

fn call_and_keep<F: FnMut(u32) -> u32>(mut fs: Vec<F>) -> (Vec<F>, u32) {
    let called = call_each(&mut fs);
    (fs, called)
}

fn main() {
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    {
        let (kept, called) = call_and_keep(vec![&mut boxed]);
        println!("{called}");
        *kept.into_iter().next().unwrap() = Box::new(|x| x + 100);
    }
    println!("{}", boxed(1));
}
