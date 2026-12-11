// A `Box<dyn Fn>` is the function it holds, which `===` tells apart, so a
// raw pointer to one decides no box of it held apart (#2717): the pointers
// a `thread_local!` makes of what it holds, or the crate's own. A box of
// such a box made a `dyn Fn` was `{ value: f }`, called as the function,
// "f is not a function", where native calls what it holds.
use std::cell::RefCell;
use std::rc::Rc;

type Reconciler = dyn Fn(u32) -> u32;

fn id<T>(t: T) -> T {
    t
}

fn reconciler(shift: u32) -> Box<Reconciler> {
    Box::new(id(Box::new(move |lanes: u32| lanes << shift)) as Box<dyn Fn(u32) -> u32 + '_>)
}

fn twice(by: u32) -> Box<dyn Fn(u32) -> u32> {
    let inner: Box<dyn Fn(u32) -> u32> = Box::new(move |x| x * by);
    Box::new(inner)
}

fn counter() -> Box<dyn FnMut() -> u32> {
    let mut n = 0;
    let inner: Box<dyn FnMut() -> u32> = Box::new(move || {
        n += 1;
        n
    });
    Box::new(inner)
}

thread_local! {
    static OWN: Box<Reconciler> = reconciler(1);
    static COUNT: RefCell<Box<dyn FnMut() -> u32>> = RefCell::new(counter());
}

fn main() {
    println!("{}", OWN.with(|own| own(3)));
    println!("{}", reconciler(2)(3));
    println!("{}", twice(5)(4));
    let mut c = counter();
    println!("{} {}", c(), c());
    println!("{} {}", COUNT.with(|c| c.borrow_mut()()), COUNT.with(|c| c.borrow_mut()()));

    // The crate's own raw pointer to a `Box<dyn Fn>`.
    let f: Box<dyn Fn(u32) -> u32> = Box::new(|x| x + 1);
    let p = &f as *const Box<dyn Fn(u32) -> u32>;
    println!("{}", unsafe { (*p)(1) });
    let boxed: Box<Box<dyn Fn(u32) -> u32>> = Box::new(f);
    println!("{}", boxed(2));
    let made: Box<dyn Fn(u32) -> u32> = boxed;
    println!("{}", made(3));

    // A box of a borrowed one, and an `Rc` of a box of one.
    let g = |x: u32| x * 10;
    let by_ref: &dyn Fn(u32) -> u32 = &g;
    let q = &by_ref as *const &dyn Fn(u32) -> u32;
    let of_ref: Box<dyn Fn(u32) -> u32 + '_> = Box::new(by_ref);
    println!("{} {}", of_ref(4), unsafe { (*q)(5) });
    let shared: Rc<dyn Fn(u32) -> u32> = Rc::new(reconciler(3));
    let again = Rc::clone(&shared);
    println!("{} {}", shared(1), again(2));
}
