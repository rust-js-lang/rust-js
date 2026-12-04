// A function in a box lent by a `&mut`, `find(&mut p)` of a `let mut p:
// Box<dyn Fn(&u32) -> bool>`, given to std's code that calls it: what the
// `&mut` refers to is called, as std's `impl FnMut for &mut F` calls it,
// not the place that holds the box (#2670). Of generic code's iterator
// and a range; `find`, `any`, `all`, `position`, `for_each` and `fold`;
// an `Option`'s `map` and `unwrap_or_else`, a `Vec`'s `retain` and
// `sort_by`, `iter::from_fn`; a `FnMut` with state, seen after; a `&mut`
// to a box given on, a field's, and one to a `&mut`; the box replaced
// between, and through a `&mut`; shared references; a plain closure; a
// call through the `&mut` itself; and a `&mut` std keeps, not calls, a
// `Vec`'s or an `Option`'s, which a write through changes the box of.
use std::cmp::Ordering;

fn by_ref<I: Iterator<Item = u32>>(mut it: I) -> Option<u32> {
    let mut p: Box<dyn Fn(&u32) -> bool> = Box::new(|x: &u32| *x > 0);
    it.find(&mut p)
}

fn concrete() -> Option<u32> {
    let mut p: Box<dyn Fn(&u32) -> bool> = Box::new(|x: &u32| *x > 1);
    (0..4).find(&mut p)
}

fn concrete_any() -> bool {
    let mut p: Box<dyn FnMut(u32) -> bool> = Box::new(|x| x > 2);
    (0..4).any(&mut p)
}

fn plain_closure() -> Option<u32> {
    let mut p = |x: &u32| *x > 2;
    (0..4).find(&mut p)
}

// Its state is the box's closure's, seen by each call and after.
fn stateful() -> u32 {
    let mut seen = 0;
    {
        let mut p: Box<dyn FnMut(u32) -> bool + '_> = Box::new(|x| {
            seen += x;
            x > 2
        });
        println!("any {}", (0..4).any(&mut p));
        println!("position {:?}", (0..6).position(&mut p));
        println!("called {}", p(10));
    }
    seen
}

fn shared() -> (Option<u32>, bool, bool) {
    let p: Box<dyn Fn(&u32) -> bool> = Box::new(|x: &u32| *x == 3);
    let q = |x: u32| x < 9;
    let r: Box<dyn Fn(u32) -> bool> = Box::new(|x| x < 4);
    ((0..5).find(&p), (0..5).all(&q), (0..5).all(&r))
}

fn generic_consumers<I: Iterator<Item = u32> + Clone>(it: I) -> (bool, u32, Option<usize>) {
    let mut small: Box<dyn FnMut(u32) -> bool> = Box::new(|x| x < 10);
    let mut add: Box<dyn FnMut(u32, u32) -> u32> = Box::new(|a, x| a + x);
    let mut big: Box<dyn FnMut(u32) -> bool> = Box::new(|x| x > 3);
    let a = it.clone().all(&mut small);
    let p = it.clone().position(&mut big);
    (a, it.fold(0, &mut add), p)
}

fn each() -> Vec<u32> {
    let mut out = Vec::new();
    {
        let mut push: Box<dyn FnMut(u32) + '_> = Box::new(|x| out.push(x * 3));
        (0..3).for_each(&mut push);
        (5..7).for_each(&mut push);
    }
    out
}

fn other_std() {
    let mut f: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x + 1);
    println!("map {:?} {:?}", Some(3).map(&mut f), None::<u32>.map(&mut f));
    let mut keep: Box<dyn FnMut(&u32) -> bool> = Box::new(|x| *x % 2 == 1);
    let mut v = vec![5, 2, 3, 4, 1];
    v.retain(&mut keep);
    let mut cmp: Box<dyn FnMut(&u32, &u32) -> Ordering> = Box::new(|a, b| b.cmp(a));
    v.sort_by(&mut cmp);
    println!("retained, sorted {v:?}");
    let mut seven: Box<dyn FnMut() -> u32> = Box::new(|| 7);
    println!("or else {} {}", None.unwrap_or_else(&mut seven), Some(1).unwrap_or_else(&mut seven));
    let mut n = 0;
    let mut next: Box<dyn FnMut() -> Option<u32> + '_> = Box::new(|| {
        n += 1;
        (n < 4).then_some(n)
    });
    let made: Vec<u32> = std::iter::from_fn(&mut next).collect();
    println!("from_fn {made:?}");
}

// A `&mut` to a box given on, as it is and reborrowed.
fn given_on(p: &mut Box<dyn FnMut(u32) -> bool>) -> (bool, bool) {
    ((0..2).any(&mut *p), (0..4).any(p))
}

struct Held {
    p: Box<dyn Fn(&u32) -> bool>,
}

fn of_a_field() -> Option<u32> {
    let mut held = Held { p: Box::new(|x| *x == 2) };
    (0..4).find(&mut held.p)
}

fn through_a_mut() -> (bool, bool) {
    let mut p: Box<dyn FnMut(u32) -> bool> = Box::new(|x| x > 2);
    let mut r = &mut p;
    let a = (0..4).any(&mut r);
    (a, (0..2).any(r))
}

fn by_a_closure() -> bool {
    let mut p: Box<dyn FnMut(u32) -> bool> = Box::new(|x| x > 2);
    let g = |q: &mut Box<dyn FnMut(u32) -> bool>| (0..4).any(q);
    g(&mut p)
}

// The box replaced between its loans, and through a `&mut`: each loan
// calls the box it then holds.
fn replaced() -> Vec<bool> {
    let mut p: Box<dyn FnMut(u32) -> bool> = Box::new(|x| x > 2);
    let mut out = vec![(0..4).any(&mut p)];
    p = Box::new(|x| x > 10);
    out.push((0..4).any(&mut p));
    let r = &mut p;
    *r = Box::new(|x| x == 1);
    out.push((0..4).any(&mut p));
    out
}

fn called_through_the_mut() -> (bool, bool) {
    let mut p: Box<dyn FnMut(u32) -> bool> = Box::new(|x| x > 2);
    let r = &mut p;
    let a = r(3);
    (a, (&mut p)(1))
}

// Kept, not called, by what's no function's parameter: the place, which
// a write through replaces the box in.
fn kept_by_std() -> (bool, bool) {
    let mut p: Box<dyn FnMut(u32) -> bool> = Box::new(|x| x > 2);
    {
        let mut held: Vec<&mut Box<dyn FnMut(u32) -> bool>> = Vec::new();
        held.push(&mut p);
        *held[0] = Box::new(|x| x == 0);
    }
    let mut q: Box<dyn FnMut(u32) -> bool> = Box::new(|x| x > 2);
    {
        let mut slot = None;
        let r = slot.insert(&mut q);
        **r = Box::new(|x| x == 9);
    }
    ((0..4).any(&mut p), (0..4).any(&mut q))
}

fn main() {
    println!("{:?}", by_ref(0..4));
    println!("{:?}", concrete());
    println!("{:?}", concrete_any());
    println!("{:?}", plain_closure());
    println!("seen {}", stateful());
    println!("{:?}", shared());
    println!("{:?}", generic_consumers(0..6));
    println!("{:?}", each());
    other_std();
    let mut p: Box<dyn FnMut(u32) -> bool> = Box::new(|x| x > 2);
    println!("{:?}", given_on(&mut p));
    println!("{:?}", of_a_field());
    println!("{:?}", through_a_mut());
    println!("{}", by_a_closure());
    println!("{:?}", replaced());
    println!("{:?}", called_through_the_mut());
    println!("{:?}", kept_by_std());
}
