// A `&mut` to a plain closure or to an iterator given to generic code in a
// field of a generic struct, `Holder<F>`, `Stepped<I>`, that it calls or
// steps: generic code calls the closure and steps the iterator the `&mut`
// refers to, not the box the struct holds it in (#2724). A field declared
// `F` and one declared `&mut F`; a tuple struct; a struct in a struct, in
// an `Option`, in a `Vec` and in a `Box`; a method of an impl bound by a
// function trait, taking `self`; a `FnMut` with state, seen after; an
// iterator stepped on by its caller after, a `for` loop over it, and its
// items given back; a function and an iterator in one struct; a `&mut dyn
// FnMut`; a `&mut` to a boxed function (#2721); generic code that gives it
// on; and generic code that keeps one without calling it, giving it back
// to its caller, who calls it and steps it.

struct Holder<F> {
    f: F,
    n: u32,
}

fn run<F: FnMut(u32) -> u32>(mut h: Holder<F>) -> u32 {
    (h.f)(h.n)
}

struct Stepped<I> {
    it: I,
}

fn step<I: Iterator<Item = u32>>(mut s: Stepped<I>) -> Option<u32> {
    s.it.next()
}

fn next_of<I: Iterator>(mut s: Stepped<I>) -> Option<I::Item> {
    s.it.next()
}

fn sum_all<I: Iterator<Item = u32>>(s: Stepped<I>) -> u32 {
    let mut t = 0;
    for x in s.it {
        t += x;
    }
    t
}

fn first_two<I: Iterator<Item = u32>>(s: Stepped<I>) -> Vec<u32> {
    s.it.take(2).collect()
}

struct Lent<'a, F> {
    f: &'a mut F,
}

fn run_lent<F: FnMut(u32) -> u32>(l: Lent<'_, F>) -> u32 {
    (l.f)(5) + (l.f)(6)
}

struct Pair<F>(F, u32);

fn run_pair<F: FnMut(u32) -> u32>(p: Pair<F>) -> u32 {
    let Pair(mut f, n) = p;
    f(n)
}

struct Outer<F> {
    inner: Holder<F>,
    k: u32,
}

fn run_outer<F: FnMut(u32) -> u32>(o: Outer<F>) -> u32 {
    run(o.inner) + o.k
}

fn run_opt<F: FnMut(u32) -> u32>(h: Option<Holder<F>>) -> u32 {
    match h {
        Some(h) => run(h),
        None => 0,
    }
}

fn run_each<F: FnMut(u32) -> u32>(hs: Vec<Holder<F>>) -> u32 {
    hs.into_iter().map(run).sum()
}

fn run_boxed<F: FnMut(u32) -> u32>(h: Box<Holder<F>>) -> u32 {
    run(*h)
}

impl<F: FnMut(u32) -> u32> Holder<F> {
    fn call(mut self) -> u32 {
        (self.f)(self.n) * 2
    }
}

struct Both<F, I> {
    f: F,
    it: I,
}

fn both<F: FnMut(u32) -> u32, I: Iterator<Item = u32>>(b: Both<F, I>) -> u32 {
    let Both { mut f, it } = b;
    it.map(|x| f(x)).sum()
}

fn on<F: FnMut(u32) -> u32>(h: Holder<F>) -> u32 {
    run(h) + 1000
}

fn keep<F: FnMut(u32) -> u32>(h: Holder<F>) -> Holder<F> {
    h
}

fn keep_stepped<I: Iterator<Item = u32>>(s: Stepped<I>) -> Stepped<I> {
    s
}

fn outer_generic<G: FnMut(u32) -> u32>(g: &mut G) -> u32 {
    run(Holder { f: g, n: 9 })
}

fn main() {
    // The issue's rows.
    let mut c = |x: u32| x + 1;
    println!("{}", run(Holder { f: &mut c, n: 3 }));
    let mut v = vec![1u32, 2].into_iter();
    println!("{:?}", step(Stepped { it: &mut v }));
    println!("{:?}", v.next());

    // A `FnMut` with state, seen after.
    let mut count = 0;
    let mut counted = |x: u32| {
        count += 1;
        x * 10
    };
    println!("{}", run(Holder { f: &mut counted, n: 4 }));
    println!("{}", run(Holder { f: &mut counted, n: 5 }));

    // An iterator stepped by generic code, then by its caller.
    let mut r = (10u32..15).into_iter();
    println!("{:?}", next_of(Stepped { it: &mut r }));
    println!("{}", sum_all(Stepped { it: (&mut r).take(2) }));
    println!("{:?}", first_two(Stepped { it: &mut r }));
    println!("{:?}", r.next());
    let mut w = vec![7u32, 8, 9].into_iter();
    println!("{}", sum_all(Stepped { it: &mut w }));
    println!("{:?}", w.next());

    // A field declared `&mut F`.
    let mut seen = Vec::new();
    let mut pushes = |x: u32| {
        seen.push(x);
        x
    };
    println!("{}", run_lent(Lent { f: &mut pushes }));
    println!("{seen:?}");

    // A tuple struct, a struct in a struct, an `Option`, a `Vec`, a `Box`.
    let mut d = |x: u32| x * 3;
    println!("{}", run_pair(Pair(&mut d, 7)));
    println!("{}", run_outer(Outer { inner: Holder { f: &mut d, n: 2 }, k: 100 }));
    println!("{}", run_opt(Some(Holder { f: &mut d, n: 3 })));
    println!("{}", run_opt::<&mut fn(u32) -> u32>(None));
    let mut e = |x: u32| x + 50;
    println!("{}", run_each(vec![Holder { f: &mut e, n: 1 }]));
    println!("{}", run_boxed(Box::new(Holder { f: &mut d, n: 4 })));

    // A method of an impl bound by a function trait.
    println!("{}", Holder { f: &mut c, n: 20 }.call());

    // A function and an iterator in one struct.
    let mut add = 0;
    let mut adds = |x: u32| {
        add += x;
        add
    };
    let mut it = vec![1u32, 2, 3].into_iter();
    println!("{}", both(Both { f: &mut adds, it: &mut it }));
    println!("add {add}");

    // A `&mut dyn FnMut`, and a `&mut` to a boxed function (#2721).
    let mut dynamic = |x: u32| x + 7;
    let as_dyn: &mut dyn FnMut(u32) -> u32 = &mut dynamic;
    println!("{}", run(Holder { f: as_dyn, n: 1 }));
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(|x| x * 100);
    println!("{}", run(Holder { f: &mut boxed, n: 2 }));
    boxed = Box::new(|x| x + 1);
    println!("{}", run(Holder { f: &mut boxed, n: 2 }));

    // Given on, by generic code, and by a generic caller.
    println!("{}", on(Holder { f: &mut c, n: 30 }));
    println!("{}", outer_generic(&mut c));

    // Kept without being called or stepped, given back.
    let kept = keep(Holder { f: &mut counted, n: 6 });
    println!("{}", (kept.f)(kept.n));
    let mut fresh = vec![30u32, 31].into_iter();
    let held = keep_stepped(Stepped { it: &mut fresh });
    println!("{:?}", held.it.next());
    println!("{:?}", fresh.next());
    let mut again = vec![4u32, 5].into_iter();
    let held = keep_stepped(Stepped { it: &mut again });
    println!("{:?}", step(held));
    println!("{:?}", again.next());
    println!("count {count}");
}
