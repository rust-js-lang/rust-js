//@ library-differs
// A `Debug` std writes through its builders, `$composed((f) => ..)`, of a
// value the program holds in a variable named `f`, as the formatter is, and
// a range's, which writes its pieces to the formatter: the formatter is
// given apart from it, `(f$1) => ..`, so what it shows is the program's
// `f`, not the formatter. A generic `Read` beside it makes the crate's
// writes fallible, so its `Option`'s `Debug` is built so (nightly #2757's
// neighbours, `recursive_eq` beside `mut_ref_given_for_a_bound`).
use std::io::{Cursor, Read};

#[derive(Debug, PartialEq, Clone)]
struct Node {
    kids: Vec<Node>,
}

fn read_two<R: Read>(mut r: R) -> [u8; 2] {
    let mut two = [0; 2];
    r.read_exact(&mut two).unwrap();
    two
}

fn main() {
    let f = Node { kids: vec![Node { kids: vec![] }] };
    let all = [f.clone()];
    assert_eq!(Some(&f), all.last());
    println!("{:?}", Some(&f));
    println!("{:#?}", (Some(&f), None::<&Node>));
    println!("{:?}", Some(&f)..None);
    let r = std::panic::catch_unwind(|| {
        let g = Node { kids: vec![] };
        assert_eq!(Some(&f), Some(&g));
    });
    println!("{}", r.is_err());
    println!("{:?}", read_two(Cursor::new(vec![1u8, 2])));
}
