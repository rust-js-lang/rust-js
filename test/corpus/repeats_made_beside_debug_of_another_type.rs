// `repeat(x)` and `repeat_n(x, n)` of a type whose `{:?}` the crate
// doesn't ask, beside one whose `{:?}` it does: std's compiled maker makes
// std's struct only of the shown type (#1401), as an adapter's maker does,
// so generic code's `RepeatN<T>` and `main`'s `RepeatN<u32>` are the
// recognizers' values, stepped, sized and cloned as theirs, where std's
// struct was made and the recognizers' steps read it (#2673).
fn repeated_n<T: Clone + std::fmt::Debug>(x: T) -> (usize, Option<T>, Option<T>, (usize, Option<usize>), usize, Vec<T>) {
    let r = std::iter::repeat_n(x, 3);
    let mut again = r.clone();
    again.next();
    (r.clone().count(), r.clone().last(), r.clone().nth(1), r.size_hint(), r.len(), again.collect())
}

fn repeated<T: Clone + std::fmt::Debug>(x: T) -> (Option<T>, Vec<T>) {
    let mut r = std::iter::repeat(x);
    let again = r.clone();
    (r.nth(3), again.take(2).collect())
}

fn ends<I: DoubleEndedIterator<Item = u8> + ExactSizeIterator + Clone>(i: I) -> (Vec<u8>, Option<u8>, usize) {
    let mut again = i.clone();
    (i.collect(), again.next_back(), again.len())
}

fn firsts<I: Iterator<Item = u8> + Clone>(i: I) -> (Vec<u8>, Vec<u8>) {
    let again = i.clone();
    (i.take(2).collect(), again.take(3).collect())
}

fn main() {
    println!("{:?}", repeated_n(5u32));
    println!("{:?}", repeated(String::from("x")));
    println!("{:?}", ends(std::iter::repeat_n(7u8, 3)));
    println!("{:?}", firsts(std::iter::repeat(7u8)));

    let r = std::iter::repeat_n(5u32, 3);
    println!("{} {:?} {:?} {}", r.clone().count(), r.clone().last(), r.size_hint(), r.len());
    let mut back = r.clone();
    println!("{:?} {:?} {:?}", back.next_back(), back.nth_back(0), back.collect::<Vec<_>>());

    // The types whose `{:?}` is asked: std's structs.
    println!("{:?}", std::iter::repeat_n('a', 2));
    println!("{:?}", std::iter::repeat('a'));
}
