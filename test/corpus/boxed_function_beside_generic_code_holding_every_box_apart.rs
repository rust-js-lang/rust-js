//@ library-refused: a `std::boxed::Box<T>` crossing to another crate's JS, a library's export
// Beside generic code's `Box<T>` over a `T` a raw pointer may point at,
// which holds every box that may be its `T` apart, `{ value }` (ADR 0852,
// #2717), a box of a function is still the function, called as it is: a
// closure boxed as a `dyn FnMut` and given through generic code, a `dyn
// Fn`, a function item's and a `fn` pointer's box (nightly #2757's
// metamorphic `dyn-fn` rewrite of `box_made_uninit_held_apart`).
trait Walk {
    fn walk(&self) -> u32;
}

impl Walk for u8 {
    fn walk(&self) -> u32 {
        u32::from(*self)
    }
}

impl<T: Walk + ?Sized> Walk for Box<T> {
    fn walk(&self) -> u32 {
        (**self).walk()
    }
}

fn address<T>(r: &T) -> usize {
    r as *const T as usize
}

fn through<T>(it: T) -> T {
    it
}

fn double(x: u32) -> u32 {
    x * 2
}

fn main() {
    let items = [1u8, 2, 3];
    let sum: u32 = items.iter().map(through(Box::new(|&b: &u8| u32::from(b)) as Box<dyn FnMut(&u8) -> u32>)).sum();
    let shown: Box<dyn Fn(u32) -> String> = Box::new(|n| format!("<{n}>"));
    let item = Box::new(double);
    let pointer: Box<fn(u32) -> u32> = Box::new(double as fn(u32) -> u32);
    println!("{sum} {} {} {}", shown(4), item(5), through(pointer)(6));
    println!("{}", Box::new(Box::new(7u8)).walk());
    if std::hint::black_box(false) {
        println!("{}", address(&0u8));
    }
}
