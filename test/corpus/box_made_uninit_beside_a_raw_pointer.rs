// A box of a number a raw pointer may point at holds it apart, `{ value }`
// (#2717), decided by what it holds: a `Box<u8>` so, a `Box<MaybeUninit<u8>>`
// not. `assume_init()` of the one gives the other, `{ value }` made of what
// it holds, and `Box::write` gives the box it wrote, so a pointer to what
// it holds reads and writes the box's place as it moves. `Box::take` gives
// what one holds and the box emptied, `Box::map` what `f` makes of what it
// holds, boxed.
use std::mem::MaybeUninit;

fn main() {
    let mut u: Box<MaybeUninit<u8>> = Box::new_uninit();
    u.write(6);
    let six: Box<u8> = unsafe { u.assume_init() };
    let p = &*six as *const u8;
    println!("{} {}", six, unsafe { *p });

    let w: Box<u8> = Box::write(Box::new_uninit(), 9);
    let q = &*w as *const u8;
    println!("{} {}", w, unsafe { *q });
    let mut moved = w;
    *moved += 1;
    println!("{} {}", moved, unsafe { *q });

    let zeroed: Box<u8> = unsafe { Box::new_zeroed().assume_init() };
    let z = &*zeroed as *const u8;
    println!("{} {}", zeroed, unsafe { *z });

    let taken = Box::new(5u8);
    let t = &*taken as *const u8;
    println!("{}", unsafe { *t });
    let (value, emptied) = Box::take(taken);
    let refilled = Box::write(emptied, value + 1);
    println!("{value} {refilled}");

    let mapped = Box::map(Box::new(2u8), |x| x * 10);
    let m = &*mapped as *const u8;
    println!("{} {}", mapped, unsafe { *m });
}
