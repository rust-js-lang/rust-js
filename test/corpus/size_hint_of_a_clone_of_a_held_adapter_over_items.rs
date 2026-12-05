// The hint of a `copied()` of a clone of an adapter a function holds,
// `skip(1)`, `take(2)`, `step_by(2)` or `rev()` over a slice's items, of
// a type parameter's and of a known type: the clone is std's struct,
// which knows its hint as Rust's does, `$sizeHint`, never a length asked
// of it, as the function makes that type held. It threw `it.len is not a
// function`, as what asks the hint holds the type, marked made knowing it
// (#2734). Held by a `let`, a `Box`, an `Option`, a tuple or a closure's
// argument alike. A function that holds one and makes another of its type
// in place holds both, a chain's parts too. Against native.
use std::fmt::Debug;

fn skipped<T: Copy + Debug>(v: &[T]) {
    let mut s = v.iter().skip(1);
    let c = s.clone();
    s.next();
    let it = c.copied();
    println!("skip {:?}", it.size_hint());
    println!("skip items {:?}", it.collect::<Vec<_>>());
    println!("skip held {:?} {:?}", s.size_hint(), s.next());
}

fn taken<T: Copy + Debug>(v: &[T]) {
    let mut s = v.iter().take(2);
    let c = s.clone();
    s.next();
    let it = c.copied();
    println!("take {:?} {:?}", it.size_hint(), it.collect::<Vec<_>>());
}

fn stepped<T: Copy + Debug>(v: &[T]) {
    let mut s = v.iter().step_by(2);
    let c = s.clone();
    s.next();
    let it = c.copied();
    println!("step_by {:?} {:?}", it.size_hint(), it.collect::<Vec<_>>());
}

fn reversed<T: Copy + Debug>(v: &[T]) {
    let mut s = v.iter().rev();
    let c = s.clone();
    s.next();
    let it = c.copied();
    println!("rev {:?} {:?}", it.size_hint(), it.collect::<Vec<_>>());
}

fn skipped_cloned<T: Clone + Debug>(v: &[T]) {
    let s = v.iter().skip(1);
    let it = s.clone().cloned();
    println!("cloned {:?} {:?}", it.size_hint(), it.collect::<Vec<_>>());
    println!("cloned held {:?}", s.count());
}

fn mapped<T: Copy + Debug>(v: &[T]) {
    let mut s = v.iter().skip(1);
    let c = s.clone();
    s.next();
    let it = c.map(|x| *x);
    println!("map {:?} {:?}", it.size_hint(), it.collect::<Vec<_>>());
}

fn clone_of_a_clone<T: Copy + Debug>(v: &[T]) {
    let s = v.iter().skip(1);
    let c = s.clone();
    let d = c.clone();
    let it = d.copied();
    println!("twice {:?} {:?}", it.size_hint(), it.collect::<Vec<_>>());
    println!("twice held {:?} {:?}", s.count(), c.count());
}

fn beside_one_in_place<T: Copy + Debug>(v: &[T]) {
    let s = v.iter().skip(1);
    let c = s.clone();
    let it = c.copied();
    println!("beside held {:?} {:?}", it.size_hint(), s.count());
    let fresh = v.iter().skip(2);
    let it = fresh.copied();
    println!("beside in place {:?} {:?}", it.size_hint(), it.collect::<Vec<_>>());
}

fn beside_a_chain_in_place<T: Copy + Debug>(v: &[T]) {
    let a = v.iter().take(3).skip(1);
    let c = a.clone();
    let it = c.copied();
    println!("chain held {:?} {}", it.size_hint(), a.count());
    let t = v.iter().take(3);
    let b = t.skip(1);
    let it = b.copied();
    println!("chain in place {:?} {:?}", it.size_hint(), it.collect::<Vec<_>>());
    let it = v.iter().take(3).skip(1).copied().map(|x| x);
    println!("chain mapped {:?} {:?}", it.size_hint(), it.collect::<Vec<_>>());
}

fn beside_one_given<T: Copy + Debug>(v: &[T], t: std::iter::Take<std::slice::Iter<'_, T>>) {
    let a = t.skip(1);
    let c = a.clone();
    let it = c.copied();
    println!("given held {:?} {}", it.size_hint(), a.count());
    let b = v.iter().take(3).skip(1);
    let it = b.copied();
    println!("given in place {:?} {:?}", it.size_hint(), it.collect::<Vec<_>>());
}

fn in_a_closure<T: Copy + Debug>(v: &[T]) {
    let hint = |s: std::iter::Skip<std::slice::Iter<'_, T>>| {
        let c = s.clone();
        let it = c.copied();
        it.size_hint()
    };
    println!("closure {:?}", hint(v.iter().skip(1)));
}

fn held_in_what_holds_it<T: Copy + Debug>(v: &[T]) {
    let boxed = Box::new(v.iter().skip(1));
    let c = (*boxed).clone();
    let it = c.copied();
    println!("boxed {:?} {:?}", it.size_hint(), it.collect::<Vec<_>>());
    let some = Some(v.iter().take(2));
    let c = some.as_ref().unwrap().clone();
    let it = c.copied();
    println!("some {:?}", it.size_hint());
    let pair = (v.iter().rev(), 0u8);
    let c = pair.0.clone();
    let it = c.copied();
    println!("tuple {:?} {}", it.size_hint(), pair.1);
}

fn made_in_a_closure<T: Copy + Debug>(v: &[T]) {
    let make = || {
        let s = v.iter().skip(1);
        let c = s.clone();
        println!("made held {}", s.count());
        c
    };
    let c = make();
    let it = c.copied();
    println!("made in a closure {:?} {:?}", it.size_hint(), it.collect::<Vec<_>>());
}

fn known(v: &[(i32, i32)]) {
    let mut s = v.iter().skip(1);
    let c = s.clone();
    s.next();
    let it = c.copied();
    println!("known {:?} {:?}", it.size_hint(), it.collect::<Vec<_>>());
    let mut t = v.iter().take(2);
    let d = t.clone();
    t.next();
    println!("known take {:?}", d.copied().size_hint());
}

fn main() {
    let pairs = [(1, 2), (3, 4), (5, 6)];
    skipped(&pairs);
    skipped(&[1u8, 2, 3]);
    skipped::<(u8, u8)>(&[]);
    taken(&pairs);
    taken(&[1u8]);
    stepped(&pairs);
    stepped(&[1u8, 2, 3, 4]);
    reversed(&pairs);
    reversed(&[1u8, 2]);
    skipped_cloned(&[String::from("a"), String::from("b"), String::from("c")]);
    mapped(&pairs);
    clone_of_a_clone(&pairs);
    beside_one_in_place(&pairs);
    beside_one_in_place(&[1u8, 2, 3, 4]);
    beside_a_chain_in_place(&[(1, 2), (3, 4), (5, 6), (7, 8)]);
    beside_a_chain_in_place(&[1u8]);
    let four = [(1, 2), (3, 4), (5, 6), (7, 8)];
    beside_one_given(&four, four.iter().take(2));
    in_a_closure(&pairs);
    held_in_what_holds_it(&pairs);
    made_in_a_closure(&pairs);
    known(&pairs);
}
