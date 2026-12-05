//@ library-differs
// A `&mut` to a boxed function given to generic code inside another type
// of a parameter, an `Option<F>`, a tuple `(F, u32)` or a `Vec<F>` of a
// function-bound `F`: generic code calls what each `&mut` refers to, as
// std's `impl FnMut for &mut F` calls it, not the place that holds the box
// (#2721). A nested tuple, an array, an `Option` of a tuple, a `Vec` of
// `Option`s and an `Option` of an `Option`; an `Option<&mut F>` of a box
// and of a `&mut` to one; a `Vec` of several boxes; a `FnMut` with state,
// seen after; the box replaced between loans and through the `&mut`; a
// plain closure; generic code that gives what it's given on, to its own
// and to std's; and generic code that keeps such an `F` without calling
// it, giving it back to its caller, who calls it and writes through it.

fn call_all<F: FnMut(u32) -> u32>(fs: Vec<F>) -> u32 {
    let mut t = 0;
    for mut f in fs {
        t += f(2);
    }
    t
}

fn call_opt<F: FnMut(u32) -> u32>(f: Option<F>) -> u32 {
    match f {
        Some(mut f) => f(3),
        None => 0,
    }
}

fn call_pair<F: FnMut(u32) -> u32>(p: (F, u32)) -> u32 {
    let (mut f, n) = p;
    f(n)
}

fn call_nested<F: FnMut(u32) -> u32>(p: ((u32, F), u32)) -> u32 {
    let ((n, mut f), m) = p;
    f(n) + f(m)
}

fn call_array<F: FnMut(u32) -> u32>(fs: [F; 2]) -> u32 {
    let [mut a, mut b] = fs;
    a(1) * 1000 + b(1)
}

fn call_opt_pair<F: FnMut(u32) -> u32>(p: Option<(F, u32)>) -> u32 {
    p.map_or(0, |(mut f, n)| f(n))
}

fn call_options<F: FnMut(u32) -> u32>(fs: Vec<Option<F>>) -> Vec<u32> {
    fs.into_iter().map(|f| f.map_or(0, |mut f| f(4))).collect()
}

fn call_opt_opt<F: FnMut(u32) -> u32>(f: Option<Option<F>>) -> u32 {
    match f {
        Some(Some(mut f)) => f(5),
        Some(None) => 1,
        None => 2,
    }
}

fn call_opt_ref<F: FnMut(u32) -> u32>(f: Option<&mut F>) -> u32 {
    match f {
        Some(f) => f(6) + f(7),
        None => 0,
    }
}

// Gives what it's given on, to generic code of its own and to std's.
fn given_on<F: FnMut(u32) -> u32>(fs: Vec<F>) -> u32 {
    call_all(fs) + 1
}

fn summed<F: FnMut(u32) -> u32>(fs: Vec<F>) -> u32 {
    fs.into_iter().map(|mut f| f(8)).sum()
}

// A generic impl's own function.
struct Calls<F>(F);

impl<F: FnMut(u32) -> u32> Calls<F> {
    fn all(fs: Vec<F>) -> u32 {
        fs.into_iter().map(|mut f| f(9)).sum()
    }
}

// A `dyn` of a trait that names `F` but gives none back, `Count<F>`.
trait Count<T> {
    fn count(&self) -> u32;
}

impl<T> Count<T> for Vec<T> {
    fn count(&self) -> u32 {
        self.len() as u32
    }
}

fn counted<F: FnMut(u32) -> u32>(c: &dyn Count<F>) -> u32 {
    c.count()
}

// Keeps without calling: what it gives back its caller calls.
fn first<F: FnMut(u32) -> u32>(v: Vec<F>) -> Option<F> {
    v.into_iter().next()
}

fn first_of<F: FnMut(u32) -> u32>(items: impl IntoIterator<Item = F>) -> Option<F> {
    items.into_iter().next()
}

fn swapped<F: FnMut(u32) -> u32>(p: (F, F)) -> (F, F) {
    (p.1, p.0)
}

struct Holder<F> {
    f: F,
    n: u32,
}

fn held<F: FnMut(u32) -> u32>(h: Holder<F>) -> (F, u32) {
    (h.f, h.n)
}

fn main() {
    // The issue's rows.
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 10);
    println!("opt {}", call_opt(Some(&mut boxed)));
    println!("pair {}", call_pair((&mut boxed, 4)));
    println!("vec {}", call_all(vec![&mut boxed]));

    // Nested, an array, an `Option` of a tuple, a `Vec` of `Option`s, an
    // `Option` of an `Option`, and `None`s.
    println!("nested {}", call_nested(((5, &mut boxed), 6)));
    let mut other: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x + 7);
    println!("array {}", call_array([&mut boxed, &mut other]));
    println!("opt pair {}", call_opt_pair(Some((&mut boxed, 9))));
    println!("opt pair none {}", call_opt_pair::<&mut Box<dyn FnMut(u32) -> u32>>(None));
    println!("options {:?}", call_options(vec![Some(&mut boxed), None, Some(&mut other)]));
    println!("opt opt {}", call_opt_opt(Some(Some(&mut boxed))));
    println!("opt none {}", call_opt_opt::<&mut Box<dyn FnMut(u32) -> u32>>(Some(None)));
    println!("none {}", call_opt::<&mut Box<dyn FnMut(u32) -> u32>>(None));

    // An `Option<&mut F>` of a box, and of a `&mut` to one.
    println!("opt ref {}", call_opt_ref(Some(&mut boxed)));
    let mut lent = &mut boxed;
    println!("opt ref lent {}", call_opt_ref(Some(&mut lent)));
    println!("opt lent {}", call_opt(Some(&mut lent)));

    // A `Vec` of several boxes, a plain closure among them through a box.
    let mut third: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * x);
    println!("several {}", call_all(vec![&mut boxed, &mut other, &mut third]));
    println!("given on {}", given_on(vec![&mut boxed, &mut third]));
    println!("summed {}", summed(vec![&mut other, &mut third]));
    println!("impl's {}", Calls::all(vec![&mut boxed, &mut third]));
    let mut closure = |x: u32| x + 1;
    println!("closure {}", call_all(vec![&mut closure]));

    // A `FnMut` with state, seen by each call and after.
    let mut calls = Vec::new();
    {
        let mut counting: Box<dyn FnMut(u32) -> u32 + '_> = Box::new(|x| {
            calls.push(x);
            x + calls.len() as u32
        });
        println!("counting {}", call_all(vec![&mut counting]));
        println!("counting pair {}", call_pair((&mut counting, 30)));
        println!("counting opt {}", call_opt(Some(&mut counting)));
        println!("counting after {}", counting(0));
    }
    println!("calls {calls:?}");

    // The box replaced between loans, and through the `&mut`.
    boxed = Box::new(|x| x + 1000);
    println!("replaced {}", call_opt(Some(&mut boxed)));
    let lent = &mut boxed;
    *lent = Box::new(|x| x + 2000);
    println!("through {}", call_pair((lent, 1)));
    println!("after {}", boxed(1));

    // Kept without calling, given back: its caller calls it and writes
    // through it.
    let kept = first(vec![&mut boxed, &mut other]).unwrap();
    println!("first {}", kept(3));
    *kept = Box::new(|x| x + 3000);
    println!("first after {}", boxed(3));
    println!("counted {}", counted(&vec![&mut boxed, &mut other]));
    let kept = first_of(vec![&mut other]).unwrap();
    println!("first of {}", kept(3));
    let (a, b) = swapped((&mut boxed, &mut other));
    println!("swapped {} {}", a(1), b(1));
    *a = Box::new(|x| x + 4000);
    println!("swapped after {} {}", boxed(1), other(1));
    let (f, n) = held(Holder { f: &mut boxed, n: 5 });
    println!("held {}", f(n));
    *f = Box::new(|x| x + 5000);
    println!("held after {}", boxed(5));
}
