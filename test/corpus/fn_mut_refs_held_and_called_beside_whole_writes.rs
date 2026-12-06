// What's kept beside the refusal of a function written whole through a
// `&mut` a field, a tuple's part or an `Option` holds (#2740): a call
// through each, whose state the variable sees after; a `Box<dyn FnMut>`
// written whole through a field's `&mut`, a generic struct's and a tuple's
// part, which changes what the variable holds; an iterator written whole
// through a field's `&mut`, in place; and a closure's own write of a
// function it captures, which is that variable's place.

struct Holder<'a, F> {
    f: &'a mut F,
}

struct DynHolder<'a> {
    f: &'a mut dyn FnMut(u32) -> u32,
}

struct BoxHolder<'a> {
    b: &'a mut Box<dyn FnMut(u32) -> u32>,
}

struct Steps<'a, 'b> {
    it: &'a mut std::slice::Iter<'b, u32>,
}

fn make(k: u32) -> impl FnMut(u32) -> u32 {
    move |x| x + k
}

fn counter() -> impl FnMut(u32) -> u32 {
    let mut n = 0;
    move |x| {
        n += 1;
        x + n
    }
}

fn call_through<F: FnMut(u32) -> u32>(h: Holder<'_, F>, x: u32) -> u32 {
    (h.f)(x) + (h.f)(x)
}

fn main() {
    // Called through a generic struct's field, its state seen after.
    let mut c = counter();
    let h = Holder { f: &mut c };
    println!("field: {} {}", (h.f)(10), (h.f)(10));
    println!("after: {}", c(10));
    // In generic code.
    println!("generic: {}", call_through(Holder { f: &mut c }, 100));
    println!("after generic: {}", c(0));
    // A `&mut dyn FnMut` field.
    let mut d = counter();
    let dh = DynHolder { f: &mut d };
    println!("dyn: {} {}", (dh.f)(1), (dh.f)(1));
    println!("after dyn: {}", d(1));
    // A tuple's part, an `Option`'s and a `Vec`'s items.
    let mut e = counter();
    let t = (&mut e, 7);
    println!("tuple: {} {}", (t.0)(t.1), (t.0)(t.1));
    let mut o = Some(&mut e);
    if let Some(f) = &mut o {
        println!("option: {}", f(0));
    }
    println!("after tuple and option: {}", e(0));
    let mut a = make(1);
    let mut b = make(2);
    let mut fs = vec![&mut a, &mut b];
    for f in fs.iter_mut() {
        println!("item: {}", f(5));
    }
    println!("vec: {}", (fs[1])(0));
    // A `Box<dyn FnMut>` written whole through a field's `&mut`: what the
    // variable holds.
    let mut boxed: Box<dyn FnMut(u32) -> u32> = Box::new(make(1));
    let bh = BoxHolder { b: &mut boxed };
    *bh.b = Box::new(make(100));
    println!("box field: {}", boxed(0));
    let gh = Holder { f: &mut boxed };
    *gh.f = Box::new(make(200));
    println!("box generic field: {}", boxed(0));
    {
        let t = (&mut boxed, 0);
        *t.0 = Box::new(make(300));
    }
    println!("box tuple: {}", boxed(0));
    // An iterator written whole through a field's `&mut`, in place.
    let v = vec![1u32, 2, 3];
    let w = vec![10u32, 20];
    let mut it = v.iter();
    let s = Steps { it: &mut it };
    *s.it = w.iter();
    println!("iter: {:?}", it.next());
    let mut it2 = v.iter();
    let gs = Holder { f: &mut it2 };
    *gs.f = w.iter();
    println!("iter generic: {:?}", it2.collect::<Vec<_>>());
    // A closure's write of the function it captures: the variable's place.
    let mut g = make(1);
    let mut set = || g = make(100);
    set();
    println!("captured: {}", g(0));
    let mut p: fn(u32) -> u32 = |x| x + 1;
    let mut set_p = |q: fn(u32) -> u32| p = q;
    set_p(|x| x + 7);
    println!("captured fn: {}", p(0));
}
