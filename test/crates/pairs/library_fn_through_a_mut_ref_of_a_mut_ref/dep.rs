//! A library's generic code declaring `f: &mut &mut F` of a function-bound
//! `F`, and `&mut &mut &mut F`, which its consumer gives a closure, a
//! function and a boxed function's `&mut`: each the function it calls
//! (ADR 0099, #2704).

pub fn call_deep<F: FnMut(u32) -> u32>(f: &mut &mut F) -> u32 {
    f(4)
}

pub fn call_deeper<F: FnMut(u32) -> u32>(f: &mut &mut &mut F) -> u32 {
    f(5) + call_deep(*f)
}

pub fn gives_on<F: FnMut(u32) -> u32>(mut f: &mut F) -> u32 {
    call_deep(&mut f) + f(6)
}
