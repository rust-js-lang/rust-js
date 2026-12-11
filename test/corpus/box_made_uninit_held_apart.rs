//@ library-refused: a `std::boxed::Box<T>` crossing to another crate's JS, a library's export
// Generic code's `Box<T>` over a `T` a raw pointer may point at holds every
// box that may be its `T` apart, `{ value }` (ADR 0852, #2717): a `vec![..]`'s
// own `Box<MaybeUninit<[T; N]>>` too. Each box std makes, `new_uninit()`,
// `new_zeroed()`, `new_uninit_slice()`, is made so, `Box::write` writes its
// `value`, `assume_init()` keeps it, and `vec![..]` reads it: `vec![1, 2]`
// was `const w = undefined; w.value = [1, 2]`, "Cannot set properties of
// undefined".
use std::mem::MaybeUninit;

trait Walk {
    fn walk(&self) -> u32;
}

impl Walk for u8 {
    fn walk(&self) -> u32 {
        u32::from(*self)
    }
}

impl Walk for Vec<u8> {
    fn walk(&self) -> u32 {
        self.iter().map(|&b| u32::from(b)).sum()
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

fn report<T: Walk>(t: &T) {
    if t.walk() == 0 {
        println!("at {}", address(t));
    }
}

fn main() {
    let w = vec![1u8, 2];
    let v = Box::new(vec![3u8, 4]);
    println!("{w:?} {v:?} {} {}", v.walk(), Box::new(Box::new(5u8)).walk());

    let mut uninit: Box<MaybeUninit<u32>> = Box::new_uninit();
    uninit.write(6);
    let six = unsafe { uninit.assume_init() };
    println!("{six}");

    let written = Box::write(Box::<[u8; 2]>::new_uninit(), [7, 8]);
    println!("{written:?}");

    let zeroed: Box<u64> = unsafe { Box::new_zeroed().assume_init() };
    println!("{zeroed}");

    let mut slots = Box::<[u16]>::new_uninit_slice(3);
    for (i, slot) in slots.iter_mut().enumerate() {
        slot.write(i as u16 * 10);
    }
    let slots = unsafe { slots.assume_init() };
    println!("{slots:?}");

    let nested = vec![vec![1u8], vec![2, 3]];
    println!("{nested:?} {}", nested.iter().map(Walk::walk).sum::<u32>());

    report(&7u8);
}
