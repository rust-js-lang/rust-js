//! A consumer giving its library's generic `&mut &mut F` a closure with
//! state, seen after, a function and a boxed function's `&mut` (#2704).

fn plus_one(x: u32) -> u32 {
    x + 1
}

pub fn main() {
    let mut seen = Vec::new();
    let mut counting = |x: u32| {
        seen.push(x);
        x * 2
    };
    println!("{}", dep::call_deep(&mut &mut counting));
    println!("{}", dep::call_deeper(&mut &mut &mut counting));
    println!("{}", dep::gives_on(&mut counting));
    println!("{seen:?}");
    println!("{}", dep::call_deep(&mut &mut plus_one));
    let mut calls = 0;
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| {
        calls += 1;
        x + calls
    });
    println!("{}", dep::call_deep(&mut &mut boxed));
    let mut lent = &mut boxed;
    println!("{}", dep::call_deeper(&mut &mut lent));
    println!("{}", dep::gives_on(&mut boxed));
    drop(boxed);
    println!("{calls}");
}
