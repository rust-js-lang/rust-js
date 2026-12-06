// `Option::as_deref_mut`, `Option::as_mut`, `Option::as_deref` and
// `Result::as_deref` given as functions, to an iterator's `map` and to an
// `Option`'s, are what their calls are. Before, the arrow of
// `as_deref_mut` read its handle's `value`, the number, where the
// `Option<&mut u8>` is the handle itself: `Cannot create property 'value'
// on number '1'` (#2750).

#[derive(Debug, Default)]
struct Point {
    x: i32,
    y: i32,
}

fn bump_all(v: &mut [Option<Box<u8>>]) {
    for r in v.iter_mut().map(Option::as_deref_mut) {
        if let Some(n) = r {
            *n = n.wrapping_add(10);
        }
    }
}

fn main() {
    // The issue's program.
    let mut v = vec![Some(Box::new(1u8)), None];
    for r in v.iter_mut().map(Option::as_deref_mut) {
        if let Some(n) = r {
            *n += 1;
        }
    }
    println!("{:?}", v);

    // Through a slice a function is given, and wrapping at its width.
    let mut w = vec![Some(Box::new(250u8)), None, Some(Box::new(3))];
    bump_all(&mut w);
    println!("{:?}", w);

    // Collected, then written.
    let mut boxes: Vec<Option<Box<u32>>> = vec![None, Some(Box::new(7)), Some(Box::new(8))];
    let refs: Vec<Option<&mut u32>> = boxes.iter_mut().map(Option::as_deref_mut).collect();
    for r in refs.into_iter().flatten() {
        *r *= 3;
    }
    println!("{:?}", boxes);

    // A `String`'s, as a `&mut str`.
    let mut names = vec![Some(String::from("ada")), None, Some(String::from("bo"))];
    for r in names.iter_mut().map(Option::as_deref_mut) {
        if let Some(s) = r {
            s.make_ascii_uppercase();
        }
    }
    println!("{:?}", names);

    // `as_mut` of numbers, a `String`, a struct and a box.
    let mut numbers = vec![Some(1u32), None, Some(u32::MAX)];
    for r in numbers.iter_mut().map(Option::as_mut) {
        if let Some(n) = r {
            *n = n.wrapping_add(1);
        }
    }
    println!("{:?}", numbers);
    let mut texts = vec![None, Some(String::from("x"))];
    for r in texts.iter_mut().map(Option::as_mut) {
        if let Some(s) = r {
            s.push('!');
        }
    }
    println!("{:?}", texts);
    let mut points = vec![Some(Point { x: 1, y: 2 }), None];
    for r in points.iter_mut().map(Option::as_mut) {
        if let Some(p) = r {
            p.x += 10;
            *p = Point { x: p.x, y: -p.y };
        }
    }
    println!("{:?}", points);
    let mut held = vec![Some(Box::new(5i64)), None];
    for r in held.iter_mut().map(Option::as_mut) {
        if let Some(b) = r {
            **b -= 6;
        }
    }
    println!("{:?}", held);
    let mut defaults: Vec<Option<Point>> = vec![None, Some(Point::default())];
    let first = defaults.iter_mut().map(Option::as_mut).find_map(|p| p);
    if let Some(p) = first {
        p.y = 9;
    }
    println!("{:?}", defaults);

    // `as_deref` given as a function, of a box, a `String` and a `Vec`.
    let read: Vec<Option<&u8>> = v.iter().map(Option::as_deref).collect();
    println!("{:?}", read);
    let words: Vec<&str> = names.iter().filter_map(Option::as_deref).collect();
    println!("{:?}", words);
    let lists = vec![Some(vec![1, 2]), None];
    let lens: Vec<usize> = lists.iter().map(Option::as_deref).map(|s| s.map_or(0, <[i32]>::len)).collect();
    println!("{:?}", lens);

    // To an `Option`'s `map`, `Result`'s `as_deref` too.
    let mut one: Option<Box<u8>> = Some(Box::new(40));
    if let Some(Some(n)) = Some(&mut one).map(Option::as_deref_mut) {
        *n += 2;
    }
    let mut none: Option<Box<u8>> = None;
    println!("{:?} {:?}", one, Some(&mut none).map(Option::as_deref_mut));
    let mut empty: Option<u32> = None;
    println!("{:?}", Some(&mut empty).map(Option::as_mut));
    let r: Result<Box<u8>, String> = Ok(Box::new(3));
    let e: Result<Box<u8>, String> = Err(String::from("no"));
    println!("{:?} {:?}", Some(&r).map(Result::as_deref), Some(&e).map(Result::as_deref));
    println!("{:?}", Some(&one).map(Option::as_deref));
    let results: Vec<Result<Box<u8>, String>> = vec![Ok(Box::new(5)), Err(String::from("e"))];
    let derefs: Vec<Result<&u8, &String>> = results.iter().map(Result::as_deref).collect();
    println!("{:?}", derefs);
}
