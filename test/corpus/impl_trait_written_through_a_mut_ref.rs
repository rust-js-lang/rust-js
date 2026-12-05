// An `impl Trait` is the value it hides: a `&mut` to one whose hidden type
// is a tuple, an array or a struct is that object, and `*r = v` writes it
// in place, so a copy of it made before is one apart. The analysis of
// what's changed in place reads THIR, which names the opaque type, `pair()`'s
// `impl Copy`; the lowering reads MIR, which names the tuple it hides; and
// the copy policy matched one against the other as they were written, so
// the tuple was never found changed: `*r = pair(20)` was refused as an
// internal error, and of an `impl Clone` of a `Vec` written in place, or a
// `Vec` of `impl Copy` pushed to, the clone made before was the value itself
// and changed with it, as was a copy of a `Holder<impl Copy>` whose own
// field is written (#2709). Now the copy policy matches each of the
// analysis's facts as the types its `impl Trait`s hide, as MIR names them,
// a `Vec<impl Copy>` as a `Vec` of what it hides too. Each row's hidden type is its own, so no other row's write decides its
// copy.
use std::fmt::Debug;

fn pair(n: i32) -> impl Copy + Debug {
    (n, n * 2)
}

fn bytes(n: u8) -> impl Copy + Debug {
    (n, u16::from(n) * 300)
}

fn triple(n: i64) -> impl Copy + Debug {
    [n, n + 1, n + 2]
}

fn nested(n: i16) -> impl Copy + Debug {
    ((n, -n), n * 3)
}

#[derive(Clone, Copy, Debug)]
struct Span {
    from: u32,
    to: (u32, u32),
}

fn span(n: u32) -> impl Copy + Debug {
    let span = Span {
        from: n,
        to: (n + 1, n + 2),
    };
    assert!(span.from < span.to.0);
    span
}

#[derive(Clone, Copy, Debug)]
struct Point {
    x: f64,
    y: f64,
}

fn point(x: f64) -> impl Copy + Debug {
    let point = Point { x, y: -x };
    assert_eq!(point.x, -point.y);
    point
}

fn wrap<T: Copy + Debug>(t: T) -> impl Copy + Debug {
    (t, 7u8)
}

fn listed(n: u64) -> impl Clone + Debug {
    vec![n, n * 10]
}

fn cell(n: i8) -> impl Copy + Debug {
    (n, n == 0)
}

fn swapped(n: usize) -> impl Copy + Debug {
    (n, [n; 2])
}

fn kept(n: i128) -> impl Copy + Debug {
    (n, 'k')
}

fn chars(c: char) -> impl Copy + Debug {
    (c, c.is_alphabetic())
}

fn floats(n: f32) -> impl Copy + Debug {
    (n, n / 2.0)
}

fn tagged(n: u8) -> impl Copy + Debug {
    (n, 'x')
}

fn count(n: u32) -> impl Copy + Debug {
    n
}

trait Make {
    fn make(&self, n: u16) -> impl Copy + Debug;
}

struct Maker;

impl Make for Maker {
    fn make(&self, n: u16) -> impl Copy + Debug {
        (n, i64::from(n) - 1)
    }
}

#[derive(Clone, Copy, Debug)]
struct Holder<T> {
    held: T,
    tag: u8,
}

fn put<T: Copy>(r: &mut T, v: T) {
    *r = v;
}

fn refill<T: Copy + Debug>(r: &mut T, make: impl Fn(T) -> T) -> T {
    let was = *r;
    *r = make(was);
    was
}

fn written_in_generic_code<T: Copy + Debug>(t: T, u: T) {
    let mut c = wrap(t);
    let d = c;
    let r = &mut c;
    *r = wrap(u);
    println!("generic code: {c:?} {d:?}");
}

fn main() {
    // The issue's program.
    let mut c = pair(2);
    let d = c;
    let r = &mut c;
    *r = pair(20);
    println!("{c:?} {d:?}");

    // A tuple of others, written through a `&mut` held a while.
    let mut b = bytes(3);
    let before = b;
    {
        let r = &mut b;
        let between = *r;
        *r = bytes(200);
        println!("bytes: {between:?}");
    }
    let after = b;
    b = bytes(9);
    println!("bytes: {b:?} {before:?} {after:?}");

    // An array.
    let mut a = triple(-4);
    let copy = a;
    let r = &mut a;
    *r = triple(100);
    println!("array: {a:?} {copy:?}");

    // A nested tuple.
    let mut n = nested(5);
    let copy = n;
    *(&mut n) = nested(-2);
    println!("nested: {n:?} {copy:?}");

    // A struct holding a tuple, and a struct of numbers.
    let mut s = span(10);
    let copy = s;
    let r = &mut s;
    *r = span(40);
    println!("span: {s:?} {copy:?}");
    let mut p = point(1.5);
    let copy = p;
    let r = &mut p;
    *r = point(-8.25);
    println!("point: {p:?} {copy:?}");

    // Of a generic function, at a type the caller gives, and in generic code.
    let mut w = wrap((1u8, 2i8));
    let copy = w;
    let r = &mut w;
    *r = wrap((3, -4));
    println!("wrap: {w:?} {copy:?}");
    written_in_generic_code("a", "b");
    written_in_generic_code(Some(1i32), None);

    // A trait method's `impl Trait`.
    let maker = Maker;
    let mut m = maker.make(4);
    let copy = m;
    let r = &mut m;
    *r = maker.make(400);
    println!("trait: {m:?} {copy:?}");

    // Inside a generic struct's field, written through a `&mut` of it.
    let mut h = Holder {
        held: cell(-1),
        tag: 1,
    };
    let copy = h;
    let held = h.held;
    let r = &mut h.held;
    *r = cell(0);
    h.tag = 2;
    println!("holder: {h:?} {copy:?} {held:?}");
    // Only the field beside it written: what's changed is the
    // `Holder<impl Copy>`, of a hidden tuple nothing writes.
    let mut beside = Holder {
        held: tagged(1),
        tag: 1,
    };
    let copy = beside;
    beside.tag = 9;
    println!("beside: {beside:?} {copy:?}");

    // Through generic code's `&mut T`, `mem::swap`, `mem::replace`, and a
    // function taking `&mut impl Copy`.
    let mut x = swapped(1);
    let mut y = swapped(2);
    let (copy_x, copy_y) = (x, y);
    std::mem::swap(&mut x, &mut y);
    println!("swap: {x:?} {y:?} {copy_x:?} {copy_y:?}");
    put(&mut x, swapped(3));
    println!("put: {x:?} {y:?} {copy_x:?} {copy_y:?}");
    let mut k = kept(-9);
    let copy = k;
    let old = std::mem::replace(&mut k, kept(90));
    println!("replace: {k:?} {old:?} {copy:?}");
    let mut f = floats(3.0);
    let mut g = floats(1.0);
    let copy = f;
    let was = refill(&mut f, |_| g);
    g = floats(8.0);
    println!("refill: {f:?} {g:?} {was:?} {copy:?}");
    let r = &mut f;
    *r = floats(-1.0);
    println!("floats: {f:?} {g:?} {copy:?}");

    // Written by a closure that took it by reference.
    let mut ch = chars('a');
    let copy = ch;
    let mut set = |c| ch = chars(c);
    set('7');
    set('z');
    println!("closure: {ch:?} {copy:?}");

    // An `impl Clone` of a `Vec` written in place, cloned before.
    let mut l = listed(1);
    let clone = l.clone();
    let r = &mut l;
    *r = listed(5);
    println!("listed: {l:?} {clone:?}");

    // A `Vec` of `impl Copy`, cloned before it's pushed to.
    let mut v = vec![pair(1)];
    let clone = v.clone();
    v.push(pair(2));
    v[0] = pair(3);
    println!("vec: {v:?} {clone:?}");
    // Of `impl Copy` hiding a number, what's changed is the `Vec` alone.
    let mut counts = vec![count(1)];
    let clone = counts.clone();
    counts.push(count(2));
    println!("counts: {counts:?} {clone:?}");
}
