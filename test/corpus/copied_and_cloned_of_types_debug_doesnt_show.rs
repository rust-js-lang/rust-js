// A `copied()` or a `cloned()` of a type whose `{:?}` the crate doesn't
// ask, beside one whose `{:?}` it does: std's struct is only the shown
// type's (#1401), so every other one, generic code's `Copied<I>` or
// `main`'s `Copied<Iter<u8>>`, is the recognizers' value, and its `clone`
// is theirs too, never std's compiled `<Copied<I> as Clone>::clone`, which
// reads the struct's `it` (#2673).
fn back_of_a_copied_clone<'a, I: DoubleEndedIterator<Item = &'a u32> + Clone>(i: I) -> Option<u32> {
    let copied = i.copied();
    let mut again = copied.clone();
    again.next_back()
}

fn back_of_a_cloned_clone<'a, I: DoubleEndedIterator<Item = &'a u32> + Clone>(i: I) -> Option<u32> {
    let cloned = i.cloned();
    let mut again = cloned.clone();
    again.next_back()
}

// Generic code that shows its own `Copied<J>`, std's struct, of what it's
// given, beside the `Copied<I>` above it doesn't show: a type parameter is
// its index and name, so a `Copied<I>` here would be the one above.
fn shown_and_cloned<'a, J: Iterator<Item = &'a u32> + Clone + std::fmt::Debug>(j: J) -> String {
    let copied = j.copied();
    let again = copied.clone();
    format!("{copied:?} {:?}", again.collect::<Vec<_>>())
}

fn twice<I: Iterator<Item = u8> + Clone>(i: I) -> (Vec<u8>, Vec<u8>) {
    let mut again = i.clone();
    again.next();
    (i.collect(), again.collect())
}

fn main() {
    let items = [1, 2];
    println!("{:?}", back_of_a_copied_clone(items.iter()));
    println!("{:?}", back_of_a_cloned_clone(items.iter()));
    println!("{}", shown_and_cloned(items.iter()));

    let small = [1u8, 2, 3];
    let copied = small.iter().copied();
    let mut again = copied.clone();
    again.next();
    println!("{:?} {:?}", copied.collect::<Vec<_>>(), again.collect::<Vec<_>>());
    let cloned = small.iter().cloned();
    let mut again = cloned.clone();
    again.next_back();
    println!("{:?} {:?}", cloned.collect::<Vec<_>>(), again.collect::<Vec<_>>());
    println!("{:?}", twice(small.iter().copied()));

    // The types whose `{:?}` is asked: std's structs.
    println!("{:?}", [1i32, 2].iter().copied());
    println!("{:?}", [String::from("a")].iter().cloned());
}
