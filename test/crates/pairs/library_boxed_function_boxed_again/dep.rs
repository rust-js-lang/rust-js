//! A library's generic function boxing the function it's given, given a
//! `Box<dyn Fn>` its own export checks at the boundary, so the box it makes
//! holds the checked function: dropped, it drops the box it was given,
//! once (#2644). The check's wrapper carried no drop, so the new drop was
//! set on it, and its drop dropped itself until the stack overflowed.
pub struct D(pub u32);

impl Drop for D {
    fn drop(&mut self) {
        println!("drop {}", self.0);
    }
}

pub fn boxed<F: Fn() -> usize + 'static>(f: F) -> Box<dyn Fn() -> usize> {
    Box::new(f)
}

pub fn holding<K: 'static>(value: K) -> Box<dyn Fn() -> usize> {
    let shared = vec![value];
    let inner: Box<dyn Fn() -> usize> = Box::new(move || shared.len());
    boxed(inner)
}
