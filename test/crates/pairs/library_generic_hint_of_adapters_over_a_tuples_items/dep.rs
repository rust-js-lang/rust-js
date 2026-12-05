//! A library's generic functions that ask the hint of adapters made in
//! place over a type parameter's items, `v.iter().skip(1).copied()`,
//! which its consumer compiles itself, from their MIR, where what it gives
//! them is copied by a dictionary, a tuple's (ADR 0914): each `skip(n)` or
//! `take(n)` made knowing its hint there, as in the library's own JS. It
//! was std's compiled struct, whose length a `copied()`'s JS `map` keeps
//! none of, though asked, `it.len is not a function` (#2631).
pub fn f<T: Copy>(v: &[T]) -> (usize, Option<usize>) {
    let it = v.iter().skip(1).copied();
    it.size_hint()
}

pub fn g<T: Copy>(v: &[T]) -> (usize, Option<usize>) {
    let it = v.iter().skip(2).copied().rev();
    it.size_hint()
}

pub fn h<T: Clone + PartialEq>(v: &[T], x: &T) -> (usize, Option<usize>) {
    let mut it = v.iter().skip(1).filter(|y| *y != x).cloned();
    let before = it.size_hint();
    it.next();
    let _ = before;
    it.size_hint()
}

pub fn taken<T: Copy>(v: &[T]) -> (usize, Option<usize>) {
    let it = v.iter().take(2).copied();
    it.size_hint()
}

/// Made and asked in a closure, a body of its own, of each slice.
pub fn in_a_closure<T: Copy>(vs: &[&[T]]) -> Vec<(usize, Option<usize>)> {
    vs.iter()
        .map(|v| {
            let it = v.iter().skip(1).copied();
            it.size_hint()
        })
        .collect()
}

/// Of a map, a filter, an enumeration and a `step_by(n)`, each made
/// knowing its hint as it is in the library's own JS.
pub fn mapped<T: Copy>(v: &[T]) -> (usize, Option<usize>) {
    let it = v.iter().map(|x| *x);
    it.size_hint()
}

pub fn kept<T: Copy + PartialEq>(v: &[T], x: T) -> (usize, Option<usize>) {
    let it = v.iter().filter(move |y| **y != x).copied();
    it.size_hint()
}

pub fn counted<T: Copy>(v: &[T]) -> (usize, Option<usize>) {
    let it = v.iter().enumerate().map(|(i, x)| (i, *x));
    it.size_hint()
}

pub fn every_other<T: Copy>(v: &[T]) -> (usize, Option<usize>) {
    let it = v.iter().step_by(2).copied();
    it.size_hint()
}

/// Asked, then stepped: what's made in place steps as Rust's.
pub fn stepped<T: Copy + std::fmt::Debug>(v: &[T]) -> String {
    let mut it = v.iter().skip(1).copied();
    let hint = it.size_hint();
    let first = it.next();
    let after = it.size_hint();
    format!("{hint:?} {first:?} {after:?} {:?}", it.collect::<Vec<T>>())
}

/// Stepped from its back, a `skip(n)` of a `take(n)`.
pub fn both<T: Copy + std::fmt::Debug>(v: &[T]) -> String {
    let mut it = v.iter().take(3).skip(1).copied();
    let hint = it.size_hint();
    format!("{hint:?} {:?} {:?}", it.next_back(), it.size_hint())
}
