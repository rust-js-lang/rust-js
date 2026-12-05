//@ compile-fail: a raw pointer to a value of a type parameter that's an `Rc`, a `Box` or a reference, whose JS is what it points to
// Generic code has one JS for every instance of its type parameter. A
// pointer to a `T` made of a reference to it, `r as *const T`, is a pointer
// to the slot that holds the `T`. Of an `Rc`, a `Box` or a reference, JS
// holds what it points to, an allocation of its own, so `r`'s JS says
// nothing of the slot: `$ptrTo(r)` was the address of what the `Rc` points
// to, `64` past the tuple where wasm32 gives `4` (#2697). It's refused, as
// the same pointer is where the type is known, `r as *const Rc<u32>`.
use std::rc::Rc;

fn address<T>(r: &T) -> usize {
    r as *const T as usize
}

fn main() {
    let kept = (2u8, Rc::new(5u32));
    let at = &raw const kept as usize;
    println!("in a tuple {} {}", address(&kept.1) - at, kept.0);
}
