//! A library's generic code whose `op=` its consumer gives a `Wrapping` or
//! a `Saturating`: `*a += b` of a `T: AddAssign`, a fold, a field of a
//! struct of its own and generic code over a slice, each given std's
//! impl's dictionary by the consumer (#2710).
use std::ops::{AddAssign, MulAssign, ShlAssign, SubAssign};

pub fn add<T: AddAssign>(a: &mut T, b: T) {
    *a += b;
}

pub fn shifted<T: ShlAssign<usize>>(a: &mut T, by: usize) {
    *a <<= by;
}

pub fn total<T: AddAssign + Copy>(items: &[T], init: T) -> T {
    let mut t = init;
    for &x in items {
        t += x;
    }
    t
}

pub fn scaled<T: MulAssign + Copy>(xs: &mut [T], by: T) {
    for x in xs.iter_mut() {
        *x *= by;
    }
}

#[derive(Clone, Copy, Debug)]
pub struct Tally<T> {
    pub count: T,
    pub step: T,
}

impl<T: SubAssign + Copy> Tally<T> {
    pub fn down(&mut self) {
        self.count -= self.step;
    }
}
