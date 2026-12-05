//@ compile-fail: inside `std::vec::Vec<F>`, which `split` calls and gives back
// A `&mut` to a boxed function given to generic code inside a `Vec<F>` it
// gives back, and of which it makes a `dyn FnMut` its caller calls, is
// refused (#2721): what's given would have to be both the function the
// `dyn` calls and the place its caller writes a new box through after.

type Lent<'a> = &'a mut Box<dyn FnMut(u32) -> u32>;

fn split<'a, F: FnMut(u32) -> u32 + 'a>(mut fs: Vec<F>) -> (Vec<F>, Box<dyn FnMut(u32) -> u32 + 'a>) {
    let last = fs.pop().unwrap();
    (fs, Box::new(last))
}

fn main() {
    let mut a: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    let mut b: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x + 1);
    {
        let (rest, mut last): (Vec<Lent>, _) = split(vec![&mut a, &mut b]);
        println!("{}", last(1));
        *rest.into_iter().next().unwrap() = Box::new(|x| x + 100);
    }
    println!("{}", a(1));
}
