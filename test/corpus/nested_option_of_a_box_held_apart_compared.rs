// An `Option` of an `Option` of a box held as its payload, compared: a box
// a raw pointer may point at holds its value apart, `{ value }` (#2717),
// an object of its own, so two of the same value are equal by what they
// hold, never by `===`, which tells two boxes apart (nightly #2757's
// neighbours, `nested_option_held_as_payload` beside
// `box_held_apart_made_a_dyn`).
fn runs(boxes: &[Option<Box<u32>>]) -> usize {
    let mut previous = None;
    let mut runs = 0;
    for boxed in boxes {
        if Some(boxed) != previous {
            runs += 1;
        }
        previous = Some(boxed);
    }
    runs
}

fn main() {
    let boxed = [None, Some(Box::new(1)), Some(Box::new(1)), None, None, Some(Box::new(2))];
    println!("{}", runs(&boxed));
    let (a, b, none) = (Some(Box::new(7u32)), Some(Box::new(7u32)), None::<Box<u32>>);
    println!(
        "{} {} {} {}",
        Some(&a) == Some(&b),
        Some(&a) != Some(&b),
        Some(&a) == Some(&none),
        Some(&none) == Some(&none)
    );
    let floats = [Some(Box::new(0.5f64)), Some(Box::new(0.5)), Some(Box::new(f64::NAN)), Some(Box::new(f64::NAN))];
    let mut last = None;
    for each in &floats {
        print!("{} ", last == Some(each));
        last = Some(each);
    }
    println!();
    // Raw pointers to each, in a branch that never runs.
    if std::hint::black_box(false) {
        let (n, x) = (0u32, 0.0f64);
        println!("{:?}", (&n as *const u32, &x as *const f64));
    }
}
