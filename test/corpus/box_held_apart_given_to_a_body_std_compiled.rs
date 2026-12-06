// In a crate with a raw pointer to a `u8` and a `u32`, in a branch that
// never runs, a box of each holds it apart, `{ value }` (#2717). A body
// `@rust-js/std` compiled, `Peekable`'s, and in the build of std's iterator
// structs (ADR 0908) `Map`'s, `Filter`'s, `Cloned`'s, `Rev`'s, given such a
// box only through a type parameter, moves it and gives it to the crate's
// own closures and impls, which read it as the crate holds it: compiled and
// run as Rust does, where it was refused as a box crossing to std's JS
// (#2751), `iter_mut().map(Option::as_deref_mut)`'s in the build of std's
// iterator structs.

fn bump_all(v: &mut [Option<Box<u8>>]) {
    for r in v.iter_mut().map(Option::as_deref_mut) {
        if let Some(n) = r {
            *n = n.wrapping_add(10);
        }
    }
}

fn main() {
    if std::hint::black_box(false) {
        let (a, b) = (1u8, 2u32);
        let pointers = (&a as *const u8, &b as *const u32);
        println!("{:?}", pointers);
    }
    // The issue's program.
    let v = vec![Some(Box::new(1u8)), None];
    let mut it = v.iter().peekable();
    println!("{:?}", it.peek());
    let first = it.next();
    println!("{:?} {:?}", first, it.peek().copied());
    println!("{:?} {:?}", it.next(), it.next());

    // Written through what `peek_mut` lends, then read after.
    let mut w = vec![Some(Box::new(5u8)), None, Some(Box::new(255))];
    let mut it = w.iter_mut().peekable();
    if let Some(Some(b)) = it.peek_mut() {
        **b += 1;
    }
    let rest: Vec<_> = it.skip(2).collect();
    println!("{:?}", rest);
    println!("{:?}", w);

    // Moved through `next_if`, each box given to the crate's closure.
    let mut taken = vec![Box::new(3u32), Box::new(9), Box::new(1)].into_iter().peekable();
    while let Some(b) = taken.next_if(|b| **b > 2) {
        println!("took {}", b);
    }
    println!("{:?}", taken.collect::<Vec<_>>());

    // `as_deref_mut` given as a function, through a slice a function is
    // given, wrapping at its width.
    let mut x = vec![Some(Box::new(250u8)), None, Some(Box::new(3))];
    bump_all(&mut x);
    println!("{:?}", x);

    // Adapters of boxes: cloned, filtered, mapped, reversed, enumerated.
    let boxes = vec![Box::new(4u8), Box::new(7), Box::new(2)];
    let cloned: Vec<Box<u8>> = boxes.iter().cloned().filter(|b| **b > 2).collect();
    println!("{:?}", cloned);
    let sums: Vec<u8> = boxes.iter().rev().map(|b| **b + 1).collect();
    println!("{:?}", sums);
    let max = boxes.iter().enumerate().max_by_key(|(_, b)| ***b);
    println!("{:?}", max);
    let mut owned: Vec<Box<u8>> = boxes.into_iter().map(|mut b| {
        *b *= 2;
        b
    }).collect();
    owned.sort();
    println!("{:?}", owned);
}
